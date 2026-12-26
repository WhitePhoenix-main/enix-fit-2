using System.Diagnostics;
using System.Net;
using System.Text.Json;
using EnixFit.Load;
using EnixFit.Progression;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Load
{
    // Both web hosts run in memory. Keep the database outside the Windows dynamic port range.
    internal sealed partial class LocalCluster
    {
        internal const int PgPort = 45439;
    }

    internal sealed class CheckFailed(string reason) : Exception(reason);
    internal static class Guard
    {
        internal static void That(bool value, string reason)
        {
            if (!value) throw new CheckFailed(reason);
        }
    }
}

namespace EnixFit.Api.Tests
{
    public sealed partial class PostgresTests
    {
        // Compare whole rows, including snapshots, command receipts and old decisions.
        // Only the three columns added in the review are excluded from this comparison.
        private static async Task<string[]> UpgradeSnapshotAsync(NpgsqlConnection pg, CancellationToken token)
        {
            using var command = new NpgsqlCommand("""
                SELECT bucket, value::text FROM (
                    SELECT 'session' AS bucket, to_jsonb(s) AS value FROM training."Sessions" s
                    UNION ALL SELECT 'workout-command', to_jsonb(r) FROM training."Operations" r
                    UNION ALL SELECT 'program', to_jsonb(p) FROM programs."Programs" p
                    UNION ALL SELECT 'version', to_jsonb(v) FROM programs."Versions" v
                    UNION ALL SELECT 'schedule', to_jsonb(c) FROM programs."Cycles" c
                    UNION ALL SELECT 'program-command', to_jsonb(r) FROM programs."Operations" r
                    UNION ALL SELECT 'card', to_jsonb(c)-'SavedSourceRevision'-'SavedVersion' FROM progression."Cards" c
                    UNION ALL SELECT 'engine-command', to_jsonb(r) FROM progression."Operations" r
                    UNION ALL SELECT 'link', to_jsonb(l)-'SetDetails' FROM coaching."Links" l
                    UNION ALL SELECT 'assignment', to_jsonb(a) FROM coaching."Assignments" a
                    UNION ALL SELECT 'coaching-command', to_jsonb(r) FROM coaching."Operations" r
                ) historical ORDER BY 1,2
                """, pg);
            await using var reader = await command.ExecuteReaderAsync(token);
            var contents = new List<string>();
            while (await reader.ReadAsync(token))
                contents.Add(reader.GetString(0) + "\n" + reader.GetString(1));
            Assert.NotEmpty(contents);
            return contents.ToArray();
        }

        private static async Task<ApiFactory> UpgradeApplicationAsync(CancellationToken token)
        {
            var directory = Directory.GetCurrentDirectory();
            try
            {
                Directory.SetCurrentDirectory(AppContext.BaseDirectory);
                return await MigratedAppAsync(token, environment: Environments.Development);
            }
            finally { Directory.SetCurrentDirectory(directory); }
        }

        [Fact]
        public async Task VerifyReviewUpgrade()
        {
            var token = TestContext.Current.CancellationToken;
            // The harness builds two isolated archives, never the developer's running API.
            var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../.."));
            var directory = new DirectoryInfo(root);
            Assert.StartsWith("upgrade-", directory.Name);
            Assert.Equal("review26", directory.Parent!.Name);
            Assert.Equal(".local", directory.Parent.Parent!.Name);
            Directory.SetCurrentDirectory(directory.Parent.Parent.Parent!.FullName);
            var old = Path.Combine(root, "previous", "tests", "backend", "bin", "Debug",
                "net10.0", "EnixFit.Api.Tests.dll");
            Assert.True(File.Exists(old));
            Assert.Equal("ENIX-PROG-02", EnixEngine.RuleVersion);
            await using var cluster = new LocalCluster();
            var version = await cluster.StartAsync(token);
            var connection = LocalCluster.Connection(cluster.Run, cluster.Password);
            await using var pg = new NpgsqlConnection(connection);
            await pg.OpenAsync(token);
            await LocalCluster.VerifyAsync(cluster.Run, pg, token);
            Environment.SetEnvironmentVariable("ENIX_TEST_POSTGRES", connection);
            var process = new ProcessStartInfo(Environment.ProcessPath!)
            {
                UseShellExecute = false, CreateNoWindow = true,
                WorkingDirectory = Path.Combine(root, "previous")
            };
            process.ArgumentList.Add(old);
            process.ArgumentList.Add("-method");
            process.ArgumentList.Add("EnixFit.Api.Tests.PostgresTests.SeedReviewUpgrade");
            process.Environment["ENIX_UPGRADE_RUN"] = cluster.Run;
            foreach (var role in new[] { "Coach", "Client" })
            {
                var password = Guid.NewGuid().ToString("N");
                process.Environment["ENIX_UPGRADE_" + role] = password;
                Environment.SetEnvironmentVariable("ENIX_UPGRADE_" + role, password);
            }
            using (var seed = Process.Start(process)!)
            {
                try
                {
                    await seed.WaitForExitAsync(token).WaitAsync(TimeSpan.FromMinutes(2), token);
                    Assert.Equal(0, seed.ExitCode);
                }
                finally
                {
                    if (!seed.HasExited) seed.Kill(entireProcessTree: true);
                }
            }

            var before = await UpgradeSnapshotAsync(pg, token);
            // The candidate migrates immediately on this database, before either login.
            await using var app = await UpgradeApplicationAsync(token);
            Assert.True(Enumerable.SequenceEqual(before, await UpgradeSnapshotAsync(pg, token)), "Existing data changed during migration");
            using var first = Browser(app);
            using var second = Browser(app);
            var coach = await UpgradeActorAsync(first, "Coach", false, cluster.Run, token);
            var client = await UpgradeActorAsync(second, "Client", false, cluster.Run, token);
            var coachBook = await EngineAsync(coach, token);
            var stale = Assert.Single(coachBook.Cards);
            Assert.Equal("expired", stale.Decision);
            Assert.Equal("rule", stale.ExpiredReason);
            Assert.Equal("ENIX-PROG-01", stale.Result.RuleVersion);
            Assert.Equal(2, stale.Result.Sources.Length);
            var retried = Decide(coachBook.Revision - 1, stale.Id, 52.5m) with
            {
                OperationId = Guid.ParseExact(cluster.Run, "N")
            };
            var replay = await ApplyEngineAsync(coach, retried, token, coachBook.Revision);
            Assert.Equal(coachBook.Revision, replay.Revision);
            Assert.Equal("expired", Assert.Single(replay.Cards).Decision);
            var program = Assert.Single(await ProgramsAsync(coach, token));
            using var refused = await SendWorkoutAsync(coach, Adjusted(program, stale), token);
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Null((await LogAsync(coach, token)).Active);
            Assert.Equal(2, (await LogAsync(coach, token)).History.Length);
            Assert.Null((await PrimaryBookAsync(client, token)).PrimaryProgramId);
            var personal = Assert.Single((await EngineAsync(client, token)).Cards);
            Assert.Equal("applied", personal.Decision);
            Assert.Equal("ENIX-PROG-01", personal.Result.RuleVersion);
            Assert.Equal(2, personal.Result.Sources.Length);
            Assert.Null(personal.Baseline);
            var history = (await LogAsync(client, token)).History;
            Assert.Equal(4, history.Length);
            var fact = Assert.Single(history, session => session.Id == personal.SessionId);
            Assert.Equal(50m, fact.Plan!.Day.Items[0].Sets[1].Weight);
            var used = Assert.Single(fact.Plan.Adjustments!);
            Assert.Equal("ENIX-PROG-01", used.RuleVersion);
            Assert.Equal(52.5m, used.Weight);
            Assert.Equal(52.5m, fact.Data.Entries[0].Sets[1].Weight);
            var link = Assert.Single((await CoachBookAsync(coach, token)).Links);
            Assert.True(link.Results);
            Assert.True(link.Feedback);
            Assert.False(link.SetDetails);
            var room = await CoachRoomAsync(coach, link.Id, token);
            var assigned = Assert.Single(room.Workouts);
            var workout = Assert.Single(history, s => s.Id == assigned.Id);
            await HiddenSetsAsync(coach, link.Id, workout, room.Revision, token);
            Assert.True(Enumerable.SequenceEqual(before, await UpgradeSnapshotAsync(pg, token)), "Legacy decisions changed during replays");
            var totals = before.GroupBy(row => row.Split('\n')[0]).ToDictionary(g => g.Key, g => g.Count());
            var report = new
            {
                result = "passed",
                postgres = version,
                original = "7b6e79b9",
                rows = totals,
                unchangedSnapshotsAndReceipts = true,
                oldGrantExcludesSets = !link.SetDetails,
                newGrantRequiredStatus = 404,
                oldDecisionReplay = true,
                oldAdjustmentStartStatus = (int)refused.StatusCode,
                appliedVersion = used.RuleVersion,
                planWeight = fact.Plan.Day.Items[0].Sets[1].Weight,
                actualWeight = fact.Data.Entries[0].Sets[1].Weight
            };
            File.WriteAllText(Path.Combine(root, "upgrade.json"), JsonSerializer.Serialize(report,
                new JsonSerializerOptions { WriteIndented = true }));
        }
    }
}
