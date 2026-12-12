using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Globalization;
using EnixFit.Load;
using Npgsql;

namespace EnixFit.ReleaseDrill;

internal sealed record PhotoLink(Guid Owner, Guid Id, string ObjectKey, DateOnly Date, int Width, int Height)
{
    internal static async Task<PhotoLink> ReadAsync(NpgsqlConnection pg, CancellationToken token)
    {
        await using var find = new NpgsqlCommand("""
            SELECT p."OwnerId", p."Id", p."ObjectKey", p."Date", p."Width", p."Height"
            FROM body."Photos" p JOIN body."States" b USING ("OwnerId")
            WHERE EXISTS (SELECT FROM training."Sessions" t WHERE t."OwnerId"=p."OwnerId")
            """, pg);
        await using var rows = await find.ExecuteReaderAsync(token);
        Guard.That(await rows.ReadAsync(token), "missing-photo-link");
        var link = new PhotoLink(rows.GetGuid(0), rows.GetGuid(1), rows.GetString(2),
            rows.GetFieldValue<DateOnly>(3), rows.GetInt32(4), rows.GetInt32(5));
        Guard.That(!await rows.ReadAsync(token), "extra-photo-link");
        return link;
    }

    // Prepare a single fixture while the API is stopped. No client requests or background writes.
    internal static async Task<PhotoLink> SeedAsync(NpgsqlConnection pg, CancellationToken token)
    {
        await using var tx = await pg.BeginTransactionAsync(token);
        await using var prepare = new NpgsqlCommand("""
            INSERT INTO body."States" ("OwnerId","Revision")
            SELECT DISTINCT "OwnerId", 1 FROM training."Sessions"
            """, pg, tx);
        Guard.That(await prepare.ExecuteNonQueryAsync(token) == 1, "unexpected-owners");
        await using var insert = new NpgsqlCommand("""
            INSERT INTO body."Photos" ("OwnerId","Id","ObjectKey","Date","Width","Height")
            SELECT "OwnerId", $1, $2, DATE '2026-01-01', 2, 2 FROM body."States"
            """, pg, tx);
        insert.Parameters.Add(new NpgsqlParameter<Guid> { TypedValue = Guid.NewGuid() });
        insert.Parameters.Add(new NpgsqlParameter<string> { TypedValue = PhotoRestoreDrill.NewKey() });
        Guard.That(await insert.ExecuteNonQueryAsync(token) == 1, "unexpected-photos");
        await tx.CommitAsync(token);
        return await ReadAsync(pg, token);
    }
}

internal static class Verify
{
    private static string phase = "prepare";
    private static readonly string Root = Directory.GetCurrentDirectory();
    private static string PgTool(string name)
    {
        var file = name + (OperatingSystem.IsWindows() ? ".exe" : "");
        var path = Path.Combine(Root, ".local", "postgres", "pgsql", "bin", file);
        return File.Exists(path) ? path : file;
    }

    // Use the publish output and the real CLI entry point. The child inherits the
    // restricted process environment created by run.ps1, not the developer profile.
    private static async Task MigrateCandidateAsync(LocalCluster cluster, NpgsqlConnection target, CancellationToken token)
    {
        await LocalCluster.VerifyAsync(cluster.Run, target, token);
        Guard.That(target.Database == cluster.Database ||
            target.Database == "enix_restore_" + cluster.Run + "_test", "migration-target");
        var binary = Path.Combine(Root, ".local", "rc18-api", "EnixFit.Api.dll");
        Guard.That(File.Exists(binary) && !File.GetAttributes(binary).HasFlag(FileAttributes.ReparsePoint) &&
            !File.GetAttributes(Path.GetDirectoryName(binary)!).HasFlag(FileAttributes.ReparsePoint), "publish-required");
        var cwd = Directory.CreateDirectory(Path.Combine(cluster.DirectoryPath, "migration")).FullName;
        var start = new ProcessStartInfo("dotnet")
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = cwd,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.ArgumentList.Add(binary);
        start.ArgumentList.Add("--migrate");
        start.Environment["ConnectionStrings__Postgres"] =
            new NpgsqlConnectionStringBuilder(LocalCluster.Connection(cluster.Run, cluster.Password))
            {
                Database = target.Database, Pooling = false, CommandTimeout = 12, Timezone = "UTC"
            }.ConnectionString;
        start.Environment["DOTNET_ENVIRONMENT"] = "Production";
        start.Environment["ASPNETCORE_ENVIRONMENT"] = "Production";
        start.Environment["ASPNETCORE_URLS"] = "http://127.0.0.1:0";
        foreach (var name in new[] { "LOCALAPPDATA", "HOME", "USERPROFILE", "APPDATA" })
            start.Environment[name] = cwd;
        using var migrate = Process.Start(start) ?? throw new CheckFailed("cli-start");
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(45));
            await Task.WhenAll(migrate.StandardOutput.BaseStream.CopyToAsync(Stream.Null, timeout.Token),
                migrate.StandardError.BaseStream.CopyToAsync(Stream.Null, timeout.Token),
                migrate.WaitForExitAsync(timeout.Token));
            Guard.That(migrate.ExitCode == 0, "cli-migration-failed");
        }
        finally
        {
            if (!migrate.HasExited) migrate.Kill();
            await migrate.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
        }
    }

    private static async Task TransferAsync(LocalCluster cluster, string database, string archive, bool restore,
        CancellationToken token)
    {
        var start = new ProcessStartInfo(PgTool(restore ? "pg_restore" : "pg_dump"))
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.Environment["PGPASSWORD"] = cluster.Password;
        start.Environment["PGCONNECT_TIMEOUT"] = "5";
        foreach (var arg in new[] { "--no-password", "--no-owner", "--no-acl", "--format=custom",
            "--host=127.0.0.1", "--port=" + LocalCluster.PgPort, "--username=load_" + cluster.Run, "--dbname=" + database })
            start.ArgumentList.Add(arg);
        if (restore)
        {
            start.ArgumentList.Add("--exit-on-error");
            start.ArgumentList.Add("--single-transaction");
            start.ArgumentList.Add(archive);
        }
        else start.ArgumentList.Add("--file=" + archive);
        using var pg = Process.Start(start) ?? throw new CheckFailed("pg-tool");
        var output = pg.StandardOutput.ReadToEndAsync(token);
        var errors = pg.StandardError.ReadToEndAsync(token);
        try
        {
            await pg.WaitForExitAsync(token);
            await Task.WhenAll(output, errors);
            Guard.That(pg.ExitCode == 0, restore ? "restore" : "dump");
        }
        finally
        {
            if (!pg.HasExited) pg.Kill();
        }
    }

    private static async Task<NpgsqlConnection> OpenAsync(LocalCluster cluster, string database, CancellationToken token)
    {
        var config = new NpgsqlConnectionStringBuilder(LocalCluster.Connection(cluster.Run, cluster.Password))
        {
            Database = database, Pooling = false, CommandTimeout = 12, Timezone = "UTC"
        };
        var connection = new NpgsqlConnection(config.ConnectionString);
        try
        {
            await connection.OpenAsync(token);
            await LocalCluster.VerifyAsync(cluster.Run, connection, token);
            return connection;
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    // Only the in-process comparison sees row content, including synthetic account fields.
    private sealed record Table(int Rows, string Digest);
    private static async Task<SortedDictionary<string, Table>> SnapshotAsync(NpgsqlConnection pg, CancellationToken token)
    {
        var names = new List<string>();
        await using (var command = new NpgsqlCommand("""
            SELECT format('%I.%I', schemaname, tablename) FROM pg_catalog.pg_tables
            WHERE schemaname NOT IN ('pg_catalog', 'information_schema') AND schemaname NOT LIKE 'pg_%'
            ORDER BY schemaname, tablename
            """, pg))
        await using (var rows = await command.ExecuteReaderAsync(token))
        {
            while (await rows.ReadAsync(token)) names.Add(rows.GetString(0));
        }
        Guard.That(names.Count(name => name.Contains("__EFMigrationsHistory", StringComparison.Ordinal)) == 9, "migration-schemas");
        var tables = new SortedDictionary<string, Table>(StringComparer.Ordinal);
        foreach (var table in names)
        {
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using var scan = new NpgsqlCommand("SELECT to_jsonb(t)::text AS doc FROM " + table +
                " t ORDER BY to_jsonb(t)::text COLLATE \"C\"", pg);
            await using var reader = await scan.ExecuteReaderAsync(token);
            int count = 0;
            while (await reader.ReadAsync(token))
            {
                hash.AppendData(Encoding.UTF8.GetBytes(reader.GetString(0) + "\n"));
                count++;
            }
            tables.Add(table, new Table(count, Convert.ToHexString(hash.GetHashAndReset())));
        }
        return tables;
    }

    private static async Task<object> ExecuteAsync(CancellationToken token)
    {
        await using var cluster = new LocalCluster();
        var version = await cluster.StartAsync(token);
        var restoredName = "enix_restore_" + cluster.Run + "_test";
        var archive = Path.Combine(cluster.DirectoryPath, "test.dump");
        phase = "migrate-empty";
        await using var source = await OpenAsync(cluster, cluster.Database, token);
        await MigrateCandidateAsync(cluster, source, token);
        var empty = await SnapshotAsync(source, token);
        Guard.That(empty["training.\"Sessions\""].Rows == 0, "non-empty-source");
        phase = "fixture";
        await using (var server = new LoopbackServer())
        {
            var pin = await server.StartAsync(cluster, token);
            using var journal = new Journal(1, pin, DateOnly.FromDateTime(DateTime.UtcNow));
            await journal.HealthAsync(token);
            await journal.PrepareAsync(token);
            await journal.StepAsync(3, token);
        }
        phase = "baseline";
        var fixture = await PhotoLink.SeedAsync(source, token);
        object? sql = null;
        async Task<PhotoLink> RestoreAsync()
        {
            var original = await SnapshotAsync(source, token);
            Guard.That(original["training.\"Sessions\""].Rows == 120, "unexpected-fixture");
            var backup = Stopwatch.StartNew();
            phase = "backup";
            await TransferAsync(cluster, cluster.Database, archive, false, token);
            var digest = SHA256.HashData(await File.ReadAllBytesAsync(archive, token));
            backup.Stop();

            var timer = Stopwatch.StartNew();
            phase = "restore";
            // Only a new database inside this newly created cluster. No drop, clean, truncate or in-place rollback.
            await using (var create = new NpgsqlCommand("CREATE DATABASE " + restoredName + " TEMPLATE template0", source))
                await create.ExecuteNonQueryAsync(token);
            await using var restored = await OpenAsync(cluster, restoredName, token);
            await using var count = new NpgsqlCommand("""
                SELECT count(*) FROM pg_catalog.pg_tables
                WHERE schemaname NOT LIKE 'pg_%' AND schemaname <> 'information_schema'
                """, restored);
            Guard.That(await count.ExecuteScalarAsync(token) is 0L, "not-empty");
            var actual = SHA256.HashData(await File.ReadAllBytesAsync(archive, token));
            Guard.That(CryptographicOperations.FixedTimeEquals(digest, actual), "backup-changed");
            await TransferAsync(cluster, restoredName, archive, true, token);
            var restoreMs = timer.ElapsedMilliseconds;
            phase = "verify";
            Guard.That(original.SequenceEqual(await SnapshotAsync(restored, token)), "different-rows");
            phase = "migrate-restored";
            await MigrateCandidateAsync(cluster, restored, token);
            Guard.That(original.SequenceEqual(await SnapshotAsync(restored, token)), "second-migration");
            Guard.That(original.SequenceEqual(await SnapshotAsync(source, token)), "source-changed");
            var link = await PhotoLink.ReadAsync(restored, token);
            Guard.That(link == fixture, "changed-photo-link");
            timer.Stop();
            sql = new
            {
                schemasWithMigrations = 9, tables = original.Count, rows = original.Values.Sum(x => x.Rows),
                workouts = 120, dumpBytes = new FileInfo(archive).Length, backupMs = backup.ElapsedMilliseconds,
                restoreMs, restoreAndVerifyMs = timer.ElapsedMilliseconds, sameRows = true,
                publishedCliFreshInstall = true, verifiedMigrationReplay = true,
                verifiedOriginalUnchanged = true, samePhotoLink = true
            };
            phase = "photo";
            return link;
        }
        phase = "photo";
        var name = OperatingSystem.IsWindows() ? "windows" : "linux";
        var rclone = Path.Combine(Root, ".local", "photos", "rclone-v1.76.1-" + name + "-amd64",
            OperatingSystem.IsWindows() ? "rclone.exe" : "rclone");
        var photo = await PhotoRestoreDrill.RunAsync(cluster, rclone, fixture, RestoreAsync, token);
        Guard.That(await PhotoLink.ReadAsync(source, token) == fixture, "source-after-cleanup");
        Guard.That(sql is not null, "sql-not-run");
        phase = "cleanup";
        return new
        {
            result = "passed", postgres = version, sql, photo
        };
    }

    public static async Task<int> Main(string[] args)
    {
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        string[] blocked = ["PG", "ENIX_", "CONNECTIONSTRINGS", "ASPNETCORE_", "AWS_", "BODYPHOTOS", "Kestrel",
            "OTEL_", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "DOTNET_ENVIRONMENT"];
        if (Environment.GetEnvironmentVariables().Keys.Cast<string>().Any(name =>
            blocked.Any(prefix => name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)))) return 2;
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(180));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; deadline.Cancel(); };
        try
        {
            if (args is ["--owned-child"]) return await LoopbackServer.ServeAsync(deadline.Token);
            if (args.Length != 0) return 2;
            var result = await ExecuteAsync(deadline.Token);
            Console.WriteLine(JsonSerializer.Serialize(result, new JsonSerializerOptions { WriteIndented = true }));
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(JsonSerializer.Serialize(new { phase, error = error.GetType().Name,
                code = (error as PostgresException)?.SqlState ?? (error as CheckFailed)?.Message ?? PhotoRestoreDrill.Failure(error) }));
            return 1;
        }
    }
}
