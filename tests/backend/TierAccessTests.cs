using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task WithTierOwnerAsync(Func<ApiFactory, LibraryOwner, CancellationToken, Task> test,
        Action<IServiceCollection>? configure = null)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(ct, configure, Environments.Development, realBilling: true);
        await WithTierAccountAsync(app, owner => test(app, owner, ct), ct);
    }

    private static async Task WithTierAccountAsync(ApiFactory app, Func<LibraryOwner, Task> test, CancellationToken ct)
    {
        await using var scope = app.Services.CreateAsyncScope();
        var identity = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        using var client = Browser(app);
        var email = $"{Guid.NewGuid():N}@example.invalid";
        var credentials = new { email, password = Guid.NewGuid().ToString("N") };
        try
        {
            var start = await CsrfAsync(client, ct);
            using var registration = await SendAsync(client, "auth/register", start.Token, credentials, ct);
            Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
            var actor = (await registration.Content.ReadFromJsonAsync<Profile>(ct))!;
            Assert.Equal("free", actor.Entitlements!.Tier);
            await test(new(client, actor.Id, (await CsrfAsync(client, ct)).Token));
        }
        finally
        {
            await identity.Users.Where(user => user.Email == email).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    private static async Task FeatureDeniedAsync(Task<HttpResponseMessage> request, CancellationToken ct)
    {
        using var denied = await request;
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        Assert.False(denied.Headers.Contains("X-Operation-Id"));
        using var problem = JsonDocument.Parse(await denied.Content.ReadAsStringAsync(ct));
        Assert.Equal("feature_required", problem.RootElement.GetProperty("code").GetString());
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01FreeAllowsUniformWeeksAndProtectsOnlyAdvancedAuthoring() =>
        WithTierOwnerAsync(async (app, owner, ct) =>
        {
            var bench = (await owner.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var plan = ExamplePlan(bench, 3);
            var block = plan.Blocks[0] with { Weeks = Enumerable.Repeat(new PlanWeek(0, false), 12).ToArray() };
            plan.Blocks[0] = block;
            foreach (var (index, strategy) in new[] { "manual", "linear", "double" }.Index())
                block.Days[index].Items[0] = block.Days[index].Items[0] with { Strategy = strategy };
            var basic = await ApplyProgramAsync(owner, Publish(plan), ct);
            Assert.Equal(36, basic.Slots.Length);
            await ApplyProgramAsync(owner, Edit(basic, "copy"), ct);
            foreach (var strategy in new[] { "percentage", "effort", "total", "custom" })
            {
                var advanced = ExamplePlan(bench, 2);
                var items = advanced.Blocks[0].Days[1].Items;
                items[0] = items[0] with { Strategy = strategy };
                await FeatureDeniedAsync(SendProgramAsync(owner, Publish(advanced), ct), ct);
            }
            var multiple = plan with { Blocks = [block, ExamplePlan(bench).Blocks[0]] };
            await FeatureDeniedAsync(SendProgramAsync(owner, Publish(multiple), ct), ct);
            foreach (var extra in new[] { new PlanWeek(0, true), new PlanWeek(1, false), new PlanWeek(-1, false) })
            {
                var altered = plan with { Blocks = [block with { Weeks = [new(0, false), extra] }] };
                await FeatureDeniedAsync(SendProgramAsync(owner, Publish(altered, basic), ct), ct);
            }
            using var invalid = await SendProgramAsync(owner, Publish(plan with { Blocks = [] }), ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            Assert.Equal(basic.Revision, (await ProgramAsync(owner, basic, ct)).Revision);
            Assert.Equal(2, (await ProgramsAsync(owner, ct)).Length);

            await SimulateTierAsync(app, owner.Id, "pro");
            var command = Publish(multiple);
            var paid = await ApplyProgramAsync(owner, command, ct);
            await SimulateTierAsync(app, owner.Id, "free");
            var replay = await ApplyProgramAsync(owner, command, ct);
            Assert.Equal(paid.Id, replay.Id);
            Assert.Equal(2, replay.Plan.Blocks.Length);
            await FeatureDeniedAsync(SendProgramAsync(owner, Edit(paid, "copy"), ct), ct);
            await FeatureDeniedAsync(SendProgramAsync(owner, Publish(multiple, paid), ct), ct);
            var skipped = await ApplyProgramAsync(owner, Edit(paid, "skip", paid.Next!.Id), ct);
            var launched = await ApplyWorkoutAsync(owner, Launch(skipped), ct);
            var completed = await ApplyWorkoutAsync(owner, Complete(launched), ct);
            Assert.Equal(paid.Version, completed.Plan!.Reference.Version);
            var latest = await ProgramAsync(owner, paid, ct);
            var simpler = await ApplyProgramAsync(owner, Publish(plan, latest), ct);
            Assert.Equal(paid.Version + 1, simpler.Version);
            Assert.Single(simpler.Plan.Blocks);
            Assert.Equal(paid.Version, Assert.Single((await LogAsync(owner, ct)).History).Plan!.Reference.Version);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01FreeCanReceiveAndUseAnAdvancedShareWithoutGrantingAuthoringRights() =>
        WithTierOwnerAsync((app, sender, ct) => WithTierAccountAsync(app, async friend =>
        {
            await sender.SaveAsync<Profile>("profile", new UpdateProfile("Author", "en", "dark", "kg", "UTC"), ct);
            await friend.SaveAsync<Profile>("profile", new UpdateProfile("User", "en", "dark", "kg", "UTC"), ct);
            var contact = await BefriendAsync(sender, friend, ct);
            var bench = (await sender.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var plan = ExamplePlan(bench);
            var items = plan.Blocks[0].Days[0].Items;
            items[0] = items[0] with { Strategy = "percentage" };
            plan.Blocks[0] = plan.Blocks[0] with { Weeks = [new(-10, true)] };
            await SimulateTierAsync(app, sender.Id, "pro");
            var source = await ApplyProgramAsync(sender, Publish(plan), ct);
            await SimulateTierAsync(app, sender.Id, "free");
            var issue = await ShareActionAsync(sender, contact, source, ct);
            var share = Assert.Single((await ApplySocialAsync(sender, issue, ct)).Shares);
            await ApplySocialAsync(friend, await GrantActionAsync(friend, "import", share.Id, ct), ct);
            await ApplySocialAsync(sender, await GrantActionAsync(sender, "revoke", share.Id, ct), ct);
            var copy = Assert.Single(await ProgramsAsync(friend, ct));
            Assert.NotEqual(source.Id, copy.Id);
            SameTemplate(plan, copy.Plan);
            await FeatureDeniedAsync(SendProgramAsync(friend, Publish(copy.Plan, copy), ct), ct);
            await FeatureDeniedAsync(SendEngineAsync(friend, Evaluate(0, copy, null), ct), ct);
            var basic = Evaluate(0, copy, null) with { Options = new("linear", 5, null, null, null, null) };
            await ApplyEngineAsync(friend, basic, ct);
            var workout = await ApplyWorkoutAsync(friend, Launch(copy), ct);
            Assert.True(workout.Plan!.Deload);
            Assert.Equal(-10, workout.Plan.WeightDeltaPct);
            await ApplyWorkoutAsync(friend, Complete(workout), ct);
            Assert.Empty((await LogAsync(sender, ct)).History);
        }, ct));

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01PlannerAndOptimizationRequireProButExistingSchedulesRemainUsable() =>
        WithTierOwnerAsync(async (app, owner, ct) =>
        {
            var exercise = (await owner.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var plan = ExamplePlan(exercise) with
            {
                StartOn = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(7),
                Mode = "fixed"
            };
            var block = plan.Blocks[0];
            block.Days[0] = block.Days[0] with { Weekday = 1 };
            plan.Blocks[0] = block with { Weeks = [new(0, false), new(-20, true)] };
            var generate = Proposal();
            await FeatureDeniedAsync(SendPreviewAsync(owner, generate, ct), ct);
            using var invalid = await SendPreviewAsync(owner, generate with { Minutes = 0 }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            await SimulateTierAsync(app, owner.Id, "trainer");
            var program = await ApplyProgramAsync(owner, Publish(plan), ct);
            var optimize = Optimize(program);
            await PreviewAsync(owner, generate, ct);
            await PreviewAsync(owner, optimize, ct);
            await SimulateTierAsync(app, owner.Id, "free");
            await FeatureDeniedAsync(SendPreviewAsync(owner, optimize, ct), ct);
            await FeatureDeniedAsync(SendPreviewAsync(owner, generate, ct), ct);
            var next = program.Next!;
            var target = next.Date!.Value.AddDays(1);
            var moved = await ApplyProgramAsync(owner, Edit(program, "move", next.Id, target), ct);
            Assert.Equal(target, moved.Next!.Date);
            Assert.Equal(program.Version, moved.Version);
            await SimulateTierAsync(app, owner.Id, "pro");
            await PreviewAsync(owner, Optimize(moved), ct);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01FreeAdaptiveAcceptsBasicStrategiesAndRefusesNewAdvancedCalculations() =>
        WithTierOwnerAsync(async (_, owner, ct) =>
        {
            var (program, gym) = await EngineSetupAsync(owner, ct);
            var mode = await ApplyEngineAsync(owner, Mode(0), ct);
            Assert.Equal("adaptive", mode.Mode);
            var evaluate = Evaluate(mode.Revision, program, gym.Id);
            RuleOptions[] advanced =
            [
                evaluate.Options!, new("effort", 5, null, null, null, null),
                new("total", 5, null, 16, null, null), new("custom", 5, null, null, 8, "minReps")
            ];
            foreach (var options in advanced)
                await FeatureDeniedAsync(SendEngineAsync(owner, evaluate with { Options = options }, ct), ct);
            Assert.Empty((await EngineAsync(owner, ct)).Cards);
            using var malformed = await SendEngineAsync(owner, evaluate with { Options = advanced[0] with { Percent = 0 } }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, malformed.StatusCode);
            program = await PerformAsync(owner, program, ct);
            program = await PerformAsync(owner, program, ct);
            var book = mode;
            foreach (var strategy in new[] { "manual", "linear", "double" })
            {
                var basic = Evaluate(book.Revision, program, gym.Id) with
                {
                    Options = new(strategy, 5, null, null, null, null)
                };
                book = await ApplyEngineAsync(owner, basic, ct);
                Assert.Equal(strategy, book.Cards[0].Options.Strategy);
            }
            var suggestion = book.Cards[0];
            Assert.Equal("suggest", suggestion.Result.Status);
            var accepted = await ApplyEngineAsync(owner, Decide(book.Revision, suggestion.Id), ct);
            var workout = await ApplyWorkoutAsync(owner, Adjusted(program, accepted.Cards[0]), ct);
            Assert.Equal(suggestion.Id, Assert.Single(workout.Plan!.Adjustments!).CardId);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01ProDecisionsCannotBypassDowngradeAndAStaleOfflineStartReservesNothing() =>
        WithTierOwnerAsync(async (app, owner, ct) =>
        {
            await SimulateTierAsync(app, owner.Id, "pro");
            var (program, _, book) = await SuggestionAsync(owner, ct);
            var proposal = Assert.Single(book.Cards);
            var accept = Decide(book.Revision, proposal.Id);
            await SimulateTierAsync(app, owner.Id, "free");
            await FeatureDeniedAsync(SendEngineAsync(owner, accept, ct), ct);
            var restricted = Assert.Single((await EngineAsync(owner, ct)).Cards);
            Assert.Equal("open", restricted.Decision);
            Assert.True(restricted.Restricted);
            Assert.Equal(proposal.Result.ProposedWeight, restricted.Result.ProposedWeight);
            var forged = JsonSerializer.SerializeToNode(accept, JsonSerializerOptions.Web)!;
            forged["restricted"] = false;
            using var invalid = await SendEngineAsync(owner, forged, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

            await SimulateTierAsync(app, owner.Id, "pro");
            var accepted = await ApplyEngineAsync(owner, accept, ct);
            var chosen = Assert.Single(accepted.Cards);
            Assert.Equal("accepted", chosen.Decision);
            Assert.False(chosen.Restricted);
            await SimulateTierAsync(app, owner.Id, "free");
            var replay = await ApplyEngineAsync(owner, accept, ct);
            Assert.Equal("accepted", Assert.Single(replay.Cards).Decision);
            Assert.True(replay.Cards[0].Restricted);
            using var refused = await SendWorkoutAsync(owner, Adjusted(program, chosen), ct);
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Contains("adjustment_changed", await refused.Content.ReadAsStringAsync(ct));
            Assert.Equal(accepted.Revision, (await EngineAsync(owner, ct)).Revision);
            Assert.Equal(program.Revision, (await ProgramAsync(owner, program, ct)).Revision);
            Assert.Null((await LogAsync(owner, ct)).Active);
            var normal = await ApplyWorkoutAsync(owner, Launch(program), ct);
            Assert.Null(normal.Plan!.Adjustments);
            Assert.Equal(50m, normal.Data.Entries[0].Sets[1].Weight);
            await ApplyWorkoutAsync(owner, Next(normal, "discard"), ct);
            await SimulateTierAsync(app, owner.Id, "pro");
            Assert.Equal("expired", Assert.Single((await EngineAsync(owner, ct)).Cards).Decision);
        });

    private sealed class HistoryReadCounter(ITrainingEvidence source, Action onRead) : ITrainingEvidence
    {
        public Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token) =>
            source.JoinAsync(transaction, owner, write, token);

        public Task<WorkoutSession[]> RecentAsync(Guid owner, CancellationToken token)
        {
            onRead();
            return source.RecentAsync(owner, token);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01FreeCanRevokeARestrictedDecisionWithoutRefreshingEvidenceOrChangingItsSnapshot()
    {
        var reads = 0;
        return WithTierOwnerAsync(async (app, owner, ct) =>
        {
            await SimulateTierAsync(app, owner.Id, "pro");
            var (program, gym, book) = await SuggestionAsync(owner, ct);
            var first = Assert.Single(book.Cards);
            var accepted = await ApplyEngineAsync(owner, Decide(book.Revision, first.Id), ct);
            var before = reads;
            Assert.True(before > 0);
            await SimulateTierAsync(app, owner.Id, "free");
            var held = Assert.Single((await EngineAsync(owner, ct)).Cards);
            Assert.True(held.Restricted);
            Assert.Equal("accepted", held.Decision);
            Assert.Equal(first.Result.ProposedWeight, held.AcceptedWeight);
            var decline = Decide(accepted.Revision, first.Id, action: "reject");
            var rejected = await ApplyEngineAsync(owner, decline, ct);
            Assert.Equal("rejected", Assert.Single(rejected.Cards).Decision);
            Assert.False(rejected.Cards[0].Restricted);
            Assert.Equal(before, reads);

            await SimulateTierAsync(app, owner.Id, "pro");
            var restored = await EngineAsync(owner, ct);
            Assert.Equal("rejected", Assert.Single(restored.Cards).Decision);
            var next = await ApplyEngineAsync(owner, Evaluate(restored.Revision, program, gym.Id), ct);
            var open = Assert.Single(next.Cards, c => c.Decision == "open");
            await SimulateTierAsync(app, owner.Id, "free");
            before = reads;
            var close = Decide(next.Revision, open.Id, action: "reject");
            var closed = await ApplyEngineAsync(owner, close, ct);
            Assert.All(closed.Cards, card => Assert.Equal("rejected", card.Decision));
            Assert.Equal(before, reads);

            await using var scope = app.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ProgressionStore>();
            var snapshots = await db.Cards.Where(c => c.OwnerId == owner.Id).Select(c => c.Snapshot).ToArrayAsync(ct);
            Assert.Equal(2, snapshots.Length);
            Assert.All(snapshots, json => Assert.DoesNotContain("\"restricted\"", json));
        }, services => services.AddScoped<ITrainingEvidence>(provider =>
            new HistoryReadCounter(new TrainingEvidence(provider.GetRequiredService<TrainingStore>()), () => reads++)));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01ExistingProWorkoutCanFinishOnFreeWithoutRewritingItsAppliedTargets() =>
        WithTierOwnerAsync(async (app, owner, ct) =>
        {
            await SimulateTierAsync(app, owner.Id, "trainer");
            var (program, _, book) = await SuggestionAsync(owner, ct);
            var accepted = await ApplyEngineAsync(owner, Decide(book.Revision, book.Cards[0].Id), ct);
            var chosen = Assert.Single(accepted.Cards);
            var start = Adjusted(program, chosen);
            var opened = await ApplyWorkoutAsync(owner, start, ct);
            await SimulateTierAsync(app, owner.Id, "free");
            var replay = await ApplyWorkoutAsync(owner, start, ct);
            Assert.Equal(opened.Id, replay.Id);
            var sets = replay.Data.Entries[0].Sets;
            sets[1] = sets[1] with { Done = true, Weight = 52.5m };
            await ApplyWorkoutAsync(owner, Next(replay, "finish"), ct);
            var log = await LogAsync(owner, ct);
            var workout = Assert.Single(log.History, w => w.Id == opened.Id);
            Assert.Equal(52.5m, workout.Data.Entries[0].Sets[1].Weight);
            Assert.Equal(50m, workout.Plan!.Day.Items[0].Sets[1].Weight);
            Assert.Equal(55m, Assert.Single(workout.Plan.Adjustments!).Weight);
            Assert.Equal("applied", Assert.Single((await EngineAsync(owner, ct)).Cards).Decision);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01SinglePeriodKeepsHistoricalRecordsWithoutComparisonsOrObservations() =>
        WithTierOwnerAsync(async (app, owner, ct) =>
        {
            const string single = "/api/v1/analytics?from=2025-01-01&to=2025-01-03";
            var both = Periods(to: "2025-01-03");
            var bench = (await owner.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var start = new DateTimeOffset(2025, 1, 1, 10, 0, 0, TimeSpan.Zero);
            var record = await LogWorkoutAsync(owner, bench.Id, 80, start.AddDays(-1), ct);
            for (var day = 0; day < 3; day++)
                await LogComparableAsync(owner, bench.Id, start.AddDays(day), 9 - day, 4 - day, ct);
            foreach (var bad in new[]
            {
                single + "&compareFrom=2025-01-01", single + "&compareTo=2025-01-02", single + "&other=1",
                single + "&compareFrom=&compareTo=", both + "&compareTo=2025-01-02",
                Periods(compareFrom: "2025-01-02"), Periods(compareFrom: "2023-01-01")
            })
            {
                using var invalid = await owner.Client.GetAsync(bad, ct);
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
            await FeatureDeniedAsync(owner.Client.GetAsync(both, ct), ct);
            var basic = await ReportAsync(owner, ct, single);
            Assert.Null(basic.Previous);
            Assert.Equal(3, basic.Current.Sessions);
            var strength = Assert.Single(basic.Series);
            Assert.Empty(strength.Previous);
            Assert.Equal("disabled", strength.Observation);
            Assert.Null(strength.RecoveryObservation);
            Assert.Equal(record.Id, Assert.Single(strength.Records, row => row.Metric == "weight").Source.SessionId);
            using var raw = JsonDocument.Parse(await owner.Client.GetStringAsync(single, ct));
            Assert.Equal(JsonValueKind.Null, raw.RootElement.GetProperty("previous").ValueKind);
            Assert.False(raw.RootElement.GetProperty("series")[0].TryGetProperty("recoveryObservation", out _));
            await SimulateTierAsync(app, owner.Id, "pro");
            var paid = await ReportAsync(owner, ct, both);
            Assert.Equal(1, paid.Previous!.Sessions);
            var series = Assert.Single(paid.Series);
            Assert.Equal(record.Id, Assert.Single(series.Previous).SessionId);
            Assert.Equal("decline", series.Observation);
            Assert.Equal("bothDeclined", series.RecoveryObservation);
            Assert.Equal(strength.Points, series.Points);
            Assert.Equal(strength.Records, series.Records);
            await SimulateTierAsync(app, owner.Id, "free");
            await FeatureDeniedAsync(owner.Client.GetAsync(both, ct), ct);
            var downgraded = await ReportAsync(owner, ct, single);
            Assert.Null(downgraded.Previous);
            Assert.Null(Assert.Single(downgraded.Series).RecoveryObservation);
        });
}
