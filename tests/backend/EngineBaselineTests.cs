using System.Net;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static EngineCommand DoubleProgression(EngineBook book, ProgramView program, Gym gym,
        Guid? item = null) => Evaluate(book.Revision, program, gym.Id) with
    {
        ItemId = item ?? program.Plan.Blocks[0].Days[0].Items[0].Id,
        Options = new("double", 2.5m, null, null, null, null)
    };

    private static EngineCommand SaveBase(EngineBook book, EngineCard card, int revision) =>
        Decide(book.Revision, card.Id, card.AcceptedWeight, "saveBase") with { SourceRevision = revision };

    private static async Task<(WorkoutSession Session, EngineBook Book, ProgramView Next)> ApplyIncreaseAsync(
        LibraryOwner actor, ProgramView program, Gym gym, CancellationToken ct, bool advanced = false)
    {
        var book = await ApplyEngineAsync(actor, Mode(0), ct);
        program = await PerformAsync(actor, program, ct);
        program = await PerformAsync(actor, program, ct);
        var request = advanced ? Evaluate(book.Revision, program, gym.Id) : DoubleProgression(book, program, gym);
        book = await ApplyEngineAsync(actor, request, ct);
        var first = Assert.Single(book.Cards);
        Assert.Equal(advanced ? 55m : 52.5m, first.Result.ProposedWeight);
        Assert.Equal(new[] { 6, 6 }, first.Result.ProposedReps);
        book = await ApplyEngineAsync(actor, Decide(book.Revision, first.Id, action: "reject"), ct);
        Assert.Equal("rejected", Assert.Single(book.Cards).Decision);
        Assert.Equal(program.Version, (await ProgramAsync(actor, program, ct)).Version);
        book = await ApplyEngineAsync(actor, request with
        {
            OperationId = Guid.NewGuid(), BaseRevision = book.Revision
        }, ct);
        var offered = Assert.Single(book.Cards, c => c.Decision == "open");
        book = await ApplyEngineAsync(actor, Decide(book.Revision, offered.Id, 52.5m), ct);
        var accepted = Assert.Single(book.Cards, c => c.Decision == "accepted");
        Assert.Null(accepted.Baseline);
        var launch = Adjusted(program, accepted);
        var opened = await ApplyWorkoutAsync(actor, launch, ct);
        await ApplyWorkoutAsync(actor, launch, ct);
        var running = await EngineAsync(actor, ct);
        Assert.Null(Assert.Single(running.Cards, c => c.Decision == "applied").Baseline);
        using var early = await SendEngineAsync(actor, SaveBase(running, accepted, opened.Revision), ct);
        Assert.Equal(HttpStatusCode.Conflict, early.StatusCode);
        var sets = opened.Data.Entries[0].Sets;
        sets[1] = sets[1] with { Done = true };
        sets[2] = sets[2] with { Done = true };
        var completed = await ApplyWorkoutAsync(actor, Next(opened, "finish"), ct);
        Assert.Equal(50m, completed.Plan!.Day.Items[0].Sets[1].Weight);
        Assert.Equal(52.5m, Assert.Single(completed.Plan.Adjustments!).Weight);
        var current = await ProgramAsync(actor, program, ct);
        Assert.Equal(program.Version, current.Version);
        Assert.Equal(50m, current.Plan.Blocks[0].Days[0].Items[0].Sets[1].Weight);
        return (completed, await EngineAsync(actor, ct), current);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R00_FreeDoubleProgressionRequiresExplicitConsentAndReplaysOneVersion() =>
        WithTierOwnerAsync(async (_, actor, ct) =>
        {
            var (program, gym) = await EngineSetupAsync(actor, ct);
            var (session, book, next) = await ApplyIncreaseAsync(actor, program, gym, ct);
            var applied = Assert.Single(book.Cards, c => c.Decision == "applied");
            Assert.Equal(new EngineBaseline("available", session.Revision, program.Version), applied.Baseline);
            var facts = JsonSerializer.Serialize((await LogAsync(actor, ct)).History);
            book = await ApplyEngineAsync(actor, DoubleProgression(book, next, gym), ct);
            var once = Assert.Single(book.Cards, c => c.Decision == "open");
            Assert.Equal("oneTime", once.Result.Reason);
            Assert.Null(once.Result.ProposedWeight);
            var command = SaveBase(book, applied, session.Revision);
            using var invalid = await SendEngineAsync(actor, command with { SourceRevision = null }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            using var forged = await SendEngineAsync(actor, command with { Weight = 55 }, ct);
            Assert.Equal(HttpStatusCode.Conflict, forged.StatusCode);
            var attempts = await Task.WhenAll(ApplyEngineAsync(actor, command, ct), ApplyEngineAsync(actor, command, ct));
            Assert.Equal(attempts[0].Revision, attempts[1].Revision);
            var adopted = Assert.Single(attempts[0].Cards, c => c.Id == applied.Id);
            Assert.Equal("applied", adopted.Decision);
            Assert.Equal(new EngineBaseline("saved", session.Revision, program.Version + 1), adopted.Baseline);
            Assert.Equal(JsonSerializer.Serialize(applied.Result), JsonSerializer.Serialize(adopted.Result));
            Assert.Equal("expired", Assert.Single(attempts[0].Cards, c => c.Id == once.Id).Decision);
            var saved = await ProgramAsync(actor, program, ct);
            Assert.Equal(next.Revision + 1, saved.Revision);
            Assert.Equal(next.Version + 1, saved.Version);
            Assert.Equal(next.Slots, saved.Slots);
            var goals = saved.Plan.Blocks[0].Days[0].Items[0].Sets;
            Assert.Equal(20m, goals[0].Weight);
            Assert.All(goals.Skip(1), goal => Assert.Equal(52.5m, goal.Weight));
            Assert.Equal(facts, JsonSerializer.Serialize((await LogAsync(actor, ct)).History));
            using var stale = await SendWorkoutAsync(actor, Launch(next), ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            using var reused = await SendEngineAsync(actor, command with { Weight = 55 }, ct);
            Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
            var evaluated = await ApplyEngineAsync(actor, DoubleProgression(attempts[0], saved, gym), ct);
            var only = Assert.Single(evaluated.Cards, c => c.Decision == "open");
            Assert.Equal("needTwo", only.Result.Reason);
            Assert.Equal(1, only.Result.ComparableCount);
            Assert.Equal(session.Id, Assert.Single(only.Result.Sources).SessionId);
            var replay = await ApplyEngineAsync(actor, command, ct, attempts[0].Revision);
            Assert.Equal(evaluated.Revision, replay.Revision);
            var nextVersion = await PerformAsync(actor, saved, ct, reps: 6);
            var current = await EngineAsync(actor, ct);
            var second = await ApplyEngineAsync(actor, DoubleProgression(current, nextVersion, gym), ct);
            var continued = Assert.Single(second.Cards, c => c.Decision == "open");
            Assert.Equal("addRep", continued.Result.Reason);
            Assert.Equal(new[] { 8, 7 }, continued.Result.ProposedReps);
            Assert.Equal(2, continued.Result.ComparableCount);
            Assert.Equal(session.Id, continued.Result.Sources[0].SessionId);
            await ApplyWorkoutAsync(actor, Next(session, "revise", session.Data with { Notes = "new" }), ct);
            var expired = Assert.Single((await EngineAsync(actor, ct)).Cards, c => c.Id == continued.Id);
            Assert.Equal("expired", expired.Decision);
            Assert.Equal("sourceChanged", expired.ExpiredReason);
            var revised = await ApplyEngineAsync(actor, DoubleProgression(second, nextVersion, gym), ct);
            var blocked = Assert.Single(revised.Cards, c => c.Decision == "open");
            Assert.Equal("sourceChanged", blocked.Result.Reason);
            Assert.Equal(1, blocked.Result.ComparableCount);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R00_BaselineRejectsAnotherAccountOldRevisionAndManualPublication() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var (program, gym) = await EngineSetupAsync(a, ct);
            var (session, book, next) = await ApplyIncreaseAsync(a, program, gym, ct);
            var applied = Assert.Single(book.Cards, c => c.Decision == "applied");
            var command = SaveBase(book, applied, session.Revision);
            using var denied = await SendEngineAsync(b, command with { BaseRevision = 0 }, ct);
            Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
            using var wrong = await SendEngineAsync(a, command, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
            using var csrf = await SendEngineAsync(a, command, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            var revised = await ApplyWorkoutAsync(a, Next(session, "revise", session.Data with { Notes = "edit" }), ct);
            using var stale = await SendEngineAsync(a, command, ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            var changed = await ApplyProgramAsync(a, Publish(next.Plan with { Name = "Manual" }, next), ct);
            using var edited = await SendEngineAsync(a, SaveBase(book, applied, revised.Revision), ct);
            Assert.Equal(HttpStatusCode.Conflict, edited.StatusCode);
            Assert.Null(Assert.Single((await EngineAsync(a, ct)).Cards, c => c.Id == applied.Id).Baseline);
            Assert.Equal(changed.Version, (await ProgramAsync(a, program, ct)).Version);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R00_CoachAssignmentsNeverOfferOrAcceptBaselinePublication() =>
        WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var (source, _) = await EngineSetupAsync(coach, ct);
            var assignment = await AssignCoachAsync(coach, client, link, source.Id, source.Version, ct);
            var copy = Assert.Single(await ProgramsAsync(client, ct));
            Assert.Equal(assignment.CopyId, copy.Id);
            var gym = await client.SaveAsync<Gym>("gyms", Grid(), ct);
            var (session, book, next) = await ApplyIncreaseAsync(client, copy, gym, ct);
            var applied = Assert.Single(book.Cards, c => c.Decision == "applied");
            Assert.Null(applied.Baseline);
            using var denied = await SendEngineAsync(client, SaveBase(book, applied, session.Revision), ct);
            Assert.Equal(HttpStatusCode.Conflict, denied.StatusCode);
            Assert.Equal(next.Version, (await ProgramAsync(client, copy, ct)).Version);
            Assert.Equal(source.Version, (await ProgramAsync(coach, source, ct)).Version);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R00_ChangingTierOrOriginalEvidenceBlocksSavingAnAppliedOffer() =>
        WithTierOwnerAsync(async (app, actor, ct) =>
        {
            await SimulateTierAsync(app, actor.Id, "pro");
            var (program, gym) = await EngineSetupAsync(actor, ct);
            var (session, book, _) = await ApplyIncreaseAsync(actor, program, gym, ct, advanced: true);
            var card = Assert.Single(book.Cards, c => c.Decision == "applied");
            var command = SaveBase(book, card, session.Revision);
            await SimulateTierAsync(app, actor.Id, "free");
            await FeatureDeniedAsync(SendEngineAsync(actor, command, ct), ct);
            Assert.Null(Assert.Single((await EngineAsync(actor, ct)).Cards, c => c.Id == card.Id).Baseline);
            await SimulateTierAsync(app, actor.Id, "pro");
            var source = (await LogAsync(actor, ct)).History.Single(s => s.Id == card.Result.Sources[0].SessionId);
            await ApplyWorkoutAsync(actor, Next(source, "revise", source.Data with { Notes = "edit" }), ct);
            using var denied = await SendEngineAsync(actor, command, ct);
            Assert.Equal(HttpStatusCode.Conflict, denied.StatusCode);
            Assert.Equal(program.Version, (await ProgramAsync(actor, program, ct)).Version);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R00_DumbbellPairAlternatesNineSessionsOnFreeWithoutReusingAnOlderPair() =>
        WithTierOwnerAsync(async (_, actor, ct) =>
        {
            var library = await actor.ReadAsync(ct);
            PlanItem Movement(string key, decimal? weight, string strategy = "manual")
            {
                var exercise = library.Exercises.Single(e => e.Media == key);
                var goal = new PlanGoal(Guid.NewGuid(), "work", weight, 8, 12, null, null);
                return new(Guid.NewGuid(), exercise.Id, null, strategy, 0, 90, [goal, goal with { Id = Guid.NewGuid() }]);
            }

            // Same two days and movement order as programs/model.ts → examples.dumbbells.
            // The athlete explicitly selects the working weights and the double strategy.
            var dayA = new PlanDay(Guid.NewGuid(), "A", null,
                [Movement("goblet", 10, "double"), Movement("dumbbellRow", 5), Movement("dumbbellCurl", 5)]);
            var dayB = new PlanDay(Guid.NewGuid(), "B", null,
                [Movement("pushup", null), Movement("goblet", 15, "double"), Movement("dumbbellRdl", 5)]);
            var block = new PlanBlock(Guid.NewGuid(), "1", [], [new(0, false)], [dayA, dayB]);
            var template = new ProgramPlan("Пара гантелей", "floating", new(2025, 1, 1), "UTC", "kg", [block]);
            var gym = await actor.SaveAsync<Gym>("gyms", new NewGym("Gym",
                [new("dumbbell", "kg", [5, 7.5m, 10, 12.5m, 15, 17.5m])]), ct);
            var program = await ApplyProgramAsync(actor, Publish(template), ct);
            var book = await ApplyEngineAsync(actor, Mode(0), ct);
            var ids = new List<Guid>();
            string[] reasons = ["noHistory", "noHistory", "needTwo", "needTwo", "increase",
                "increase", "needTwo", "belowRange", "increase", "incomplete"];
            for (var index = 0; index < reasons.Length; index++)
            {
                var day = index % 2 == 0 ? dayA : dayB;
                var position = day.Items[index % 2];
                Assert.Equal(day.Id, program.Next!.DayId);
                book = await ApplyEngineAsync(actor, DoubleProgression(book, program, gym, position.Id), ct);
                var card = Assert.Single(book.Cards, c => c.Decision == "open");
                Assert.Equal(reasons[index], card.Result.Reason);
                var expected = ids.Where((_, i) => i % 2 == index % 2 && (day != dayA || index < 6 || i >= 4))
                    .TakeLast(2).ToArray();
                Assert.Equal(expected, card.Result.Sources.Select(s => s.SessionId));
                Assert.All(card.Result.Sources, source => Assert.Equal(position.Id, source.EntryId));
                if (index == 5) Assert.Equal(17.5m, card.Result.ProposedWeight);
                if (index == 6) Assert.Equal(1, card.Result.ComparableCount);
                if (index == 8) Assert.Equal(15m, card.Result.ProposedWeight);
                if (index == 9)
                {
                    Assert.Equal(0, card.Result.ComparableCount);
                    break;
                }

                var launch = Launch(program);
                if (index == 4)
                {
                    Assert.Equal(12.5m, card.Result.ProposedWeight);
                    book = await ApplyEngineAsync(actor, Decide(book.Revision, card.Id), ct);
                    launch = launch with { AdjustmentIds = [card.Id] };
                    var target = launch.Data.Entries[0].Sets;
                    for (var i = 0; i < target.Length; i++)
                        target[i] = target[i] with { Weight = card.Result.ProposedWeight, Reps = 8 };
                }
                var opened = await ApplyWorkoutAsync(actor, launch, ct);
                ids.Add(opened.Id);
                foreach (var entry in opened.Data.Entries)
                {
                    for (var i = 0; i < entry.Sets.Length; i++)
                    {
                        var goblet = entry.Id == position.Id;
                        entry.Sets[i] = entry.Sets[i] with
                        {
                            Done = !(goblet && index == 7 && i == 1),
                            Reps = goblet && index == 5 && i == 1 ? 7 : 12
                        };
                    }
                }
                var finished = await ApplyWorkoutAsync(actor, Next(opened, "finish"), ct);
                book = await EngineAsync(actor, ct);
                if (index == 4)
                {
                    var used = Assert.Single(book.Cards, c => c.Id == card.Id);
                    Assert.Equal("available", used.Baseline!.Status);
                    book = await ApplyEngineAsync(actor, SaveBase(book, used, finished.Revision), ct);
                    Assert.Equal("saved", Assert.Single(book.Cards, c => c.Id == card.Id).Baseline!.Status);
                }
                program = await ProgramAsync(actor, program, ct);
                var days = program.Plan.Blocks[0].Days;
                Assert.Equal(index >= 4 ? 12.5m : 10m, days[0].Items[0].Sets[0].Weight);
                Assert.Equal(5m, days[0].Items[1].Sets[0].Weight);
                Assert.Equal(15m, days[1].Items[1].Sets[0].Weight);
            }
            var history = (await LogAsync(actor, ct)).History;
            Assert.Equal(9, history.Length);
            Assert.Equal("ABABABABA", string.Concat(history.Reverse().Select(s => s.Plan!.Day.Name)));
            Assert.Equal(9, history.Select(s => s.Plan!.Reference.SlotId).Distinct().Count());
        });
}
