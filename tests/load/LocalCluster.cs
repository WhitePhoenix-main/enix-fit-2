using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using Npgsql;

namespace EnixFit.Load;

// Never attach to an existing server. A new random role, password, directory,
// process identity, address and database name must all match before migration.
internal sealed partial class LocalCluster : IAsyncDisposable
{
    // Each harness pins PgPort at compile time. Only Kestrel needs a second port.
    static partial void CheckServerPort();
    internal static readonly string Root = Path.GetFullPath(Path.Combine(".local", "load"));
    private static readonly string PgBin = Path.GetFullPath(Path.Combine(".local", "postgres", "pgsql", "bin"));

    internal readonly string Run = Guid.NewGuid().ToString("N");
    internal readonly string Password = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    internal string DirectoryPath => Path.Combine(Root, Run);
    internal string Data => Path.Combine(DirectoryPath, "data");
    internal string Database => $"enix_load_{Run}_test";
    private string Marker => Path.Combine(DirectoryPath, "owner");
    private string PidFile => Path.Combine(Data, "postmaster.pid");
    private bool starting;
    private bool owned;
    private FileStream? lease;

    private static void FreePort(int port)
    {
        using var probe = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
        try { probe.Start(1); }
        catch (SocketException) { throw new CheckFailed($"loopback-port-{port}-unavailable"); }
    }

    private static bool Plain(string path) => Directory.Exists(path) &&
        (File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0;

    private static string Tool(string command)
    {
        var file = command + (OperatingSystem.IsWindows() ? ".exe" : "");
        var local = Path.Combine(PgBin, file);
        return File.Exists(local) ? local : file;
    }

    private static async Task RunToolAsync(string name, string[] arguments, CancellationToken token)
    {
        // On Windows postgres inherits the pg_ctl pipe handles. Waiting for EOF
        // would block until the very server we need to use is shut down.
        var capture = name != "pg_ctl" || arguments[0] != "start";
        var start = new ProcessStartInfo(Tool(name))
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = capture, RedirectStandardError = capture
        };
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        using var tool = Process.Start(start) ?? throw new CheckFailed("pg-tool");
        var output = capture ? tool.StandardOutput.ReadToEndAsync(token) : Task.FromResult("");
        var errors = capture ? tool.StandardError.ReadToEndAsync(token) : Task.FromResult("");
        try
        {
            await tool.WaitForExitAsync(token);
            await Task.WhenAll(output, errors);
            Guard.That(tool.ExitCode == 0, "pg-" + name);
            if (arguments[0] == "--version")
                Guard.That((await output).Contains(" 18.", StringComparison.Ordinal), "requires-pg18");
        }
        finally
        {
            // Only our direct utility process, never an arbitrary PID from a file.
            if (!tool.HasExited) tool.Kill();
        }
    }

    private static void MakePrivate(string path)
    {
        Guard.That(!Path.Exists(path), "run-path-in-use");
        if (OperatingSystem.IsWindows())
        {
            var owner = WindowsIdentity.GetCurrent().User ?? throw new CheckFailed("no-local-owner");
            var rules = new DirectorySecurity();
            rules.SetAccessRuleProtection(true, false);
            rules.AddAccessRule(new FileSystemAccessRule(owner, FileSystemRights.FullControl,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None,
                AccessControlType.Allow));
            new DirectoryInfo(path).Create(rules);
        }
        else Directory.CreateDirectory(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        Guard.That(Plain(path), "unexpected-run-directory");
    }

    private bool OwnsDirectory() => owned && Plain(Path.GetFullPath(".local")) && Plain(Root) && Plain(DirectoryPath) &&
        Path.GetDirectoryName(Path.GetFullPath(DirectoryPath)) == Root &&
        Guid.TryParseExact(Run, "N", out _) && File.Exists(Marker) &&
        !File.GetAttributes(Marker).HasFlag(FileAttributes.ReparsePoint) && File.ReadAllText(Marker) == Run;

    private void VerifyPid()
    {
        Guard.That(OwnsDirectory() && Plain(Data) && File.Exists(PidFile), "missing-pg-pid");
        var lines = File.ReadAllLines(PidFile);
        Guard.That(lines.Length >= 4 && int.TryParse(lines[0], out var pid) && pid > 0 &&
            Path.GetFullPath(lines[1]) == Data && lines[3] == PgPort.ToString(), "unexpected-pg-pid");
        using var postgres = Process.GetProcessById(int.Parse(lines[0]));
        Guard.That(!postgres.HasExited && postgres.ProcessName.Equals("postgres", StringComparison.OrdinalIgnoreCase),
            "unexpected-pg-process");
    }

    internal static string Connection(string run, string password, bool maintenance = false)
    {
        Guard.That(Guid.TryParseExact(run, "N", out _) && password.Length == 64 && password.All(char.IsAsciiHexDigit),
            "invalid-run");
        return new NpgsqlConnectionStringBuilder
        {
            Host = "127.0.0.1", Port = PgPort, Database = maintenance ? "postgres" : $"enix_load_{run}_test",
            Username = "load_" + run, Password = password, MaxPoolSize = 6, Pooling = !maintenance,
            Timeout = 3, CommandTimeout = 5, SslMode = SslMode.Disable, ApplicationName = "enix-local-load"
        }.ConnectionString;
    }

    internal static async Task<string> VerifyAsync(string run, NpgsqlConnection pg, CancellationToken token)
    {
        using var command = new NpgsqlCommand("""
            SELECT current_database(), current_user, host(inet_server_addr()), inet_server_port(),
                   current_setting('data_directory'), current_setting('server_version')
            """, pg);
        await using var reader = await command.ExecuteReaderAsync(token);
        Guard.That(await reader.ReadAsync(token) && reader.GetString(0) == pg.Database &&
            reader.GetString(1) == "load_" + run && reader.GetString(2) == "127.0.0.1" &&
            reader.GetInt32(3) == PgPort && Path.GetFullPath(reader.GetString(4)) == Path.Combine(Root, run, "data") &&
            reader.GetString(5).StartsWith("18.", StringComparison.Ordinal), "wrong-pg-target");
        return reader.GetString(5);
    }

    internal async Task<string> StartAsync(CancellationToken token)
    {
        Guard.That(Plain(Path.GetFullPath(".local")) && File.Exists("backend/EnixFit.slnx"), "wrong-working-directory");
        Directory.CreateDirectory(Root);
        Guard.That(Plain(Root), "unsafe-load-directory");
        lease = new FileStream(Path.Combine(Root, "run.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        FreePort(PgPort);
        CheckServerPort();
        Guard.That(new DriveInfo(Path.GetPathRoot(Root)!).AvailableFreeSpace >= 1024L * 1024 * 1024, "low-disk");
        await RunToolAsync("initdb", ["--version"], token);
        await RunToolAsync("pg_ctl", ["--version"], token);
        MakePrivate(DirectoryPath);
        File.WriteAllText(Marker, Run);
        owned = true;

        var passwordFile = Path.Combine(DirectoryPath, "initial.pw");
        File.WriteAllText(passwordFile, Password + "\n");
        try
        {
            await RunToolAsync("initdb", ["-D", Data, "-U", "load_" + Run, "-E", "UTF8", "--locale=C",
                "--auth=scram-sha-256", "--pwfile=" + passwordFile], token);
        }
        finally
        {
            if (OwnsDirectory()) File.Delete(passwordFile);
        }
        Guard.That(Plain(Data), "invalid-initdb-directory");
        File.AppendAllText(Path.Combine(Data, "postgresql.conf"), $"""

            listen_addresses = '127.0.0.1'
            port = {PgPort}
            unix_socket_directories = ''
            max_connections = 16
            shared_buffers = '32MB'
            work_mem = '2MB'
            max_parallel_workers_per_gather = 0
            log_min_error_statement = 'panic'
            log_statement = 'none'

            """);
        starting = true;
        await RunToolAsync("pg_ctl", ["start", "-D", Data, "-l", Path.Combine(DirectoryPath, "pg.log"),
            "-w", "-t", "20"], token);
        VerifyPid();
        await using var pg = new NpgsqlConnection(Connection(Run, Password, maintenance: true));
        await pg.OpenAsync(token);
        var version = await VerifyAsync(Run, pg, token);
        // Identifier contains only a fixed prefix, local UUID hex digits and a fixed suffix.
        using var create = new NpgsqlCommand("CREATE DATABASE " + Database, pg);
        await create.ExecuteNonQueryAsync(token);
        return version;
    }

    private static void VerifyNoLinks(string path)
    {
        foreach (var item in new DirectoryInfo(path).EnumerateFileSystemInfos())
        {
            Guard.That(!item.Attributes.HasFlag(FileAttributes.ReparsePoint), "unexpected-link-in-run");
            if (item is DirectoryInfo) VerifyNoLinks(item.FullName);
        }
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            if (!owned) return;
            Guard.That(OwnsDirectory(), "unsafe-cleanup");
            if (starting)
            {
                VerifyPid();
                using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(25));
                await RunToolAsync("pg_ctl", ["stop", "-D", Data, "-m", "fast", "-w", "-t", "20"], stop.Token);
                Guard.That(!File.Exists(PidFile), "pg-still-running");
            }
            VerifyNoLinks(DirectoryPath);
            Guard.That(OwnsDirectory() && !File.Exists(PidFile), "unsafe-cleanup");
            Directory.Delete(DirectoryPath, recursive: true);
        }
        finally
        {
            lease?.Dispose();
        }
    }
}
