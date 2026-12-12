using System.Reflection;
using EnixFit.Api;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Load;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace EnixFit.ReleaseDrill;

// Exercise the actual purge and S3 cleanup against the restored throwaway clone.
// The synthetic decision represents a deletion request made AFTER the snapshot.
// This is not a source of deletion events or a production reconciliation tool.
internal static class DeletionReplay
{
    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Current { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Current;
    }

    private static async Task<long> CountAsync(NpgsqlConnection pg, string table, CancellationToken token)
    {
        await using var scan = new NpgsqlCommand("SELECT count(*) FROM " + table, pg);
        return (long)(await scan.ExecuteScalarAsync(token))!;
    }

    internal static async Task CheckAsync(LocalCluster cluster, PhotoLink link, IConfiguration settings,
        CancellationToken token)
    {
        var database = "enix_restore_" + cluster.Run + "_test";
        var dsn = new NpgsqlConnectionStringBuilder(LocalCluster.Connection(cluster.Run, cluster.Password))
            { Database = database, Pooling = false, Timezone = "UTC" };
        await using var pg = new NpgsqlConnection(dsn.ConnectionString);
        await pg.OpenAsync(token);
        await LocalCluster.VerifyAsync(cluster.Run, pg, token);
        Guard.That(pg.Database == database && await PhotoLink.ReadAsync(pg, token) == link &&
            await CountAsync(pg, "identity.\"AspNetUsers\"", token) == 1 &&
            await CountAsync(pg, "identity.\"Sessions\"", token) > 0 &&
            settings["BodyPhotos:Endpoint"] == "http://127.0.0.1:55914" &&
            settings["BodyPhotos:Bucket"]?.StartsWith("restore-", StringComparison.Ordinal) == true,
            "wrong-replay-target");

        var at = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        var clock = new Clock(at);
        var due = at.AddDays(7);
        settings["ConnectionStrings:Postgres"] = dsn.ConnectionString;
        var services = new ServiceCollection();
        services.AddSingleton(settings);
        services.AddSingleton<Microsoft.Extensions.Hosting.IHostEnvironment>(new DrillHost());
        services.AddLogging();
        services.AddSingleton<TimeProvider>(clock);
        services.AddIdentityModule();
        services.AddBillingModule();
        services.AddExercisesModule();
        services.AddTrainingModule();
        services.AddProgramsModule();
        services.AddProgressionModule();
        services.AddBodyModule();
        services.AddSocialModule();
        services.AddCoachingModule();
        services.AddSingleton(new ArchiveLimit(128 * 1024 * 1024));
        services.AddScoped(typeof(IAccountData), typeof(ArchiveLimit).Assembly.GetType("EnixFit.Api.AccountData", true)!);
        services.AddSingleton<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>(
            new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider());
        await using var provider = services.BuildServiceProvider();
        await using var scope = provider.CreateAsyncScope();
        var data = scope.ServiceProvider.GetRequiredService<IAccountData>();
        // Only a fixture with this exact owner, e-mail suffix and no previous deadline is accepted.
        await using (var tx = await pg.BeginTransactionAsync(token))
        {
            await using var mark = new NpgsqlCommand("""
                UPDATE identity."AspNetUsers" SET "DeleteAt" = $1
                WHERE "Id" = $2 AND "DeleteAt" IS NULL AND "Email" LIKE '%@example.invalid'
                """, pg, tx);
            mark.Parameters.Add(new NpgsqlParameter<DateTimeOffset> { TypedValue = due });
            mark.Parameters.Add(new NpgsqlParameter<Guid> { TypedValue = link.Owner });
            Guard.That(await mark.ExecuteNonQueryAsync(token) == 1, "wrong-replay-user");
            await data.SetSuspensionAsync(tx, link.Owner, true, token);
            await using var revoke = new NpgsqlCommand("DELETE FROM identity.\"Sessions\" WHERE \"UserId\" = $1", pg, tx);
            revoke.Parameters.Add(new NpgsqlParameter<Guid> { TypedValue = link.Owner });
            Guard.That(await revoke.ExecuteNonQueryAsync(token) > 0, "missing-session");
            await tx.CommitAsync(token);
        }

        var purgeType = typeof(AccountPurgeWorker).Assembly.GetType("EnixFit.Identity.AccountPurge", true)!;
        var purge = scope.ServiceProvider.GetRequiredService(purgeType);
        var remove = purgeType.GetMethod("RemoveAsync", BindingFlags.NonPublic | BindingFlags.Instance)!;
        Task<bool> Purge() => (Task<bool>)remove.Invoke(purge, [link.Owner, token])!;
        clock.Current = due.AddSeconds(-1);
        Guard.That(!await Purge() && await CountAsync(pg, "identity.\"Sessions\"", token) == 0 &&
            await CountAsync(pg, "training.\"Sessions\"", token) == 120, "before-deadline");
        clock.Current = due;
        Guard.That(await Purge() && !await Purge(), "deadline-or-replay");
        foreach (var table in new[] { "identity.\"AspNetUsers\"", "training.\"Sessions\"", "body.\"Photos\"" })
            Guard.That(await CountAsync(pg, table, token) == 0, "cascade");
        Guard.That(await CountAsync(pg, "body.\"PhotoDeletes\"", token) == 1, "missing-outbox");
        var body = typeof(PhotoModule).Assembly;
        var cleanup = body.GetType("EnixFit.Body.PhotoCleanup", true)!;
        var rowType = body.GetType("EnixFit.Body.BodyPhotoDeleteRow", true)!;
        var pending = Activator.CreateInstance(rowType)!;
        rowType.GetProperty("OwnerId")!.SetValue(pending, link.Owner);
        rowType.GetProperty("PhotoId")!.SetValue(pending, link.Id);
        rowType.GetProperty("ObjectKey")!.SetValue(pending, link.ObjectKey);
        for (int repeat = 0; repeat < 2; repeat++)
            await (Task)cleanup.GetMethod("TryRemoveAsync")!.Invoke(provider.GetRequiredService(cleanup), [pending, token])!;
        Guard.That(await CountAsync(pg, "body.\"PhotoDeletes\"", token) == 0, "outbox-not-drained");
    }

    private sealed class DrillHost : Microsoft.Extensions.Hosting.IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Development";
        public string ApplicationName { get; set; } = "EnixFit.ReleaseDrill";
        public string ContentRootPath { get; set; } = "";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } =
            new Microsoft.Extensions.FileProviders.NullFileProvider();
    }
}
