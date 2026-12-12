using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static EngineCommand Mode(int revision, string mode = "adaptive") =>
        new(Guid.NewGuid(), revision, "mode", mode, null, null, null, null, null, null);

    private static EngineCommand Evaluate(int revision, ProgramView program, Guid? gym) =>
        new(Guid.NewGuid(), revision, "evaluate", null,
            new(program.Id, program.Version, program.Next!.Id), program.Plan.Blocks[0].Days[0].Items[0].Id,
            gym, new("percentage", 5, 10, null, null, null), null, null);

    private static EngineCommand Decide(int revision, Guid card, decimal? weight = null, string action = "accept") =>
        new(Guid.NewGuid(), revision, action, null, null, null, null, null, card, weight);

    private static async Task<HttpResponseMessage> SendEngineAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/engine/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<EngineBook> ApplyEngineAsync(LibraryOwner actor, EngineCommand command,
        CancellationToken ct, int? applied = null)
    {
        using var response = await SendEngineAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var book = (await response.Content.ReadFromJsonAsync<EngineBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        Assert.Equal((applied ?? book.Revision).ToString(),
            Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        return book;
    }

    private static async Task<EngineBook> EngineAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var response = await actor.Client.GetAsync("/api/v1/engine", ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var book = (await response.Content.ReadFromJsonAsync<EngineBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    private static NewGym Grid(string name = "Gym") =>
        new(name, [new("bench", "kg", []), new("barbell", "kg", [50m, 52.5m, 55m, 60m])]);

    private static async Task<(ProgramView Program, Gym Gym)> EngineSetupAsync(LibraryOwner actor, CancellationToken ct)
    {
        var bench = (await actor.ReadAsync(ct)).Exercises.Single(item => item.Media == "bench");
        var plan = ExamplePlan(bench);
        var day = plan.Blocks[0].Days[0];
        var work = new PlanGoal(Guid.NewGuid(), "work", 50, 6, 8, null, null);
        day.Items[0] = day.Items[0] with
        {
            Sets =
            [
                work with { Id = Guid.NewGuid(), Kind = "warmup", Weight = 20 },
                work,
                work with { Id = Guid.NewGuid() }
            ]
        };
        var program = await ApplyProgramAsync(actor, Publish(plan), ct);
        return (program, await actor.SaveAsync<Gym>("gyms", Grid(), ct));
    }

    private static async Task<ProgramView> PerformAsync(LibraryOwner actor, ProgramView program, CancellationToken ct,
        int reps = 8)
    {
        var opened = await ApplyWorkoutAsync(actor, Launch(program), ct);
        var sets = opened.Data.Entries[0].Sets;
        sets[1] = sets[1] with { Done = true, Reps = 8 };
        sets[2] = sets[2] with { Done = true, Reps = reps };
        await ApplyWorkoutAsync(actor, Next(opened, "finish"), ct);
        return await ProgramAsync(actor, program, ct);
    }

    private static async Task<(ProgramView Program, Gym Gym, EngineBook Book)> SuggestionAsync(
        LibraryOwner actor, CancellationToken ct, int reps = 8)
    {
        var (program, gym) = await EngineSetupAsync(actor, ct);
        await ApplyEngineAsync(actor, Mode(0), ct);
        program = await PerformAsync(actor, program, ct, reps);
        program = await PerformAsync(actor, program, ct, reps);
        var evaluation = Evaluate(1, program, gym.Id);
        if (reps < 8) evaluation = evaluation with { Options = new("double", 5, null, null, null, null) };
        var book = await ApplyEngineAsync(actor, evaluation, ct);
        Assert.Equal("suggest", Assert.Single(book.Cards).Result.Status);
        return (program, gym, book);
    }

    private static WorkoutCommand Adjusted(ProgramView program, EngineCard card)
    {
        var launch = Launch(program) with { AdjustmentIds = [card.Id] };
        var sets = launch.Data.Entries[0].Sets;
        for (var i = 1; i < sets.Length; i++)
            sets[i] = sets[i] with { Weight = card.AcceptedWeight, Reps = card.Result.ProposedReps[i - 1] };
        return launch;
    }

    [Fact]
    public async Task EngineContractIsPrivateTypedAndHasNoReverseAssemblyDependency()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync("/api/v1/engine", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var post = schema.RootElement.GetProperty("paths").GetProperty("/api/v1/engine/operations").GetProperty("post");
        Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
        var headers = post.GetProperty("parameters").EnumerateArray().Where(param =>
            param.GetProperty("required").GetBoolean()).Select(param => param.GetProperty("name").GetString()).ToArray();
        Assert.Contains("X-CSRF-TOKEN", headers);
        Assert.Contains("X-Expected-Actor", headers);
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        var source = models.GetProperty("EngineSource").GetProperty("properties");
        foreach (var name in new[] { "reps", "weights", "rir", "rpe" })
        {
            var types = source.GetProperty(name).GetProperty("items").GetProperty("type").EnumerateArray()
                .Select(t => t.GetString()).ToArray();
            Assert.Contains("null", types);
            Assert.Contains(name == "reps" ? "integer" : "number", types);
            Assert.DoesNotContain("string", types);
        }
        Assert.DoesNotContain(typeof(WorkoutCommand).Assembly.GetReferencedAssemblies(),
            reference => reference.Name == "EnixFit.Progression");
        Assert.DoesNotContain(typeof(ProgramPlan).Assembly.GetReferencedAssemblies(),
            reference => reference.Name == "EnixFit.Progression");
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task EngineRejectsForeignInputsForgedPayloadsAndStaleOrReusedCommands() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var (program, gym) = await EngineSetupAsync(a, ct);
            var own = await EngineSetupAsync(b, ct);
            var initial = await EngineAsync(a, ct);
            Assert.Equal(0, initial.Revision);
            Assert.Equal("manual", initial.Mode);
            Assert.Empty(initial.Cards);
            var evaluate = Evaluate(0, program, gym.Id);
            using var csrf = await SendEngineAsync(a, evaluate, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var actor = await SendEngineAsync(a, evaluate, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, actor.StatusCode);
            using var foreign = await SendEngineAsync(b, evaluate, ct);
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
            using var wrongGym = await SendEngineAsync(b, Evaluate(0, own.Program, gym.Id), ct);
            Assert.Equal(HttpStatusCode.NotFound, wrongGym.StatusCode);
            var forged = JsonSerializer.SerializeToNode(evaluate, JsonSerializerOptions.Web)!;
            forged["ownerId"] = b.Id;
            using var bad = await SendEngineAsync(a, forged, ct);
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            forged.AsObject().Remove("ownerId");
            forged["options"]!["maxStep"] = "5";
            using var wrongType = await SendEngineAsync(a, forged, ct);
            Assert.Equal(HttpStatusCode.BadRequest, wrongType.StatusCode);
            var unsafeRule = new RuleOptions("custom", 5, null, null, 2, "arbitraryFunction()");
            using var invalid = await SendEngineAsync(a, evaluate with { Options = unsafeRule }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            var attempts = await Task.WhenAll(ApplyEngineAsync(a, evaluate, ct), ApplyEngineAsync(a, evaluate, ct));
            var manual = Assert.Single(attempts[0].Cards);
            Assert.Equal("manual", manual.Result.Status);
            Assert.Equal(manual.Id, Assert.Single(attempts[1].Cards).Id);
            using var unseen = await SendEngineAsync(b, Decide(0, manual.Id), ct);
            Assert.Equal(HttpStatusCode.NotFound, unseen.StatusCode);
            Assert.Empty((await EngineAsync(b, ct)).Cards);
            using var reused = await SendEngineAsync(a, evaluate with { GymId = null }, ct);
            Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
            using var stale = await SendEngineAsync(a, Mode(0), ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            using var noOffer = await SendEngineAsync(a, Decide(1, manual.Id), ct);
            Assert.Equal(HttpStatusCode.Conflict, noOffer.StatusCode);
            var switched = await ApplyEngineAsync(a, Mode(1), ct);
            Assert.Equal("expired", Assert.Single(switched.Cards).Decision);
            var replay = await ApplyEngineAsync(a, evaluate, ct, applied: 1);
            Assert.Equal(2, replay.Revision);
            Assert.Equal("adaptive", replay.Mode);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task OneTimeWeightAppliesOnlyToWorkingDraftsInOneAtomicStart() => WithOwnersAsync(async (a, _, ct) =>
    {
        var (program, _, book) = await SuggestionAsync(a, ct);
        var card = Assert.Single(book.Cards);
        Assert.Equal(2, card.Result.Sources.Length);
        Assert.Equal(2, card.Result.Goals.Length);
        Assert.Equal(55m, card.Result.ProposedWeight);
        foreach (var weight in new[] { 50, 51, 60 })
        {
            using var refused = await SendEngineAsync(a, Decide(book.Revision, card.Id, weight), ct);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        }
        var accept = Decide(book.Revision, card.Id, 52.5m);
        var accepted = await ApplyEngineAsync(a, accept, ct);
        card = Assert.Single(accepted.Cards);
        Assert.Equal("accepted", card.Decision);
        Assert.Equal(52.5m, card.AcceptedWeight);
        var start = Adjusted(program, card);
        var forged = Adjusted(program, card);
        forged.Data.Entries[0].Sets[0] = forged.Data.Entries[0].Sets[0] with { Weight = 52.5m };
        using var invalid = await SendWorkoutAsync(a, forged, ct);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(accepted.Revision, (await EngineAsync(a, ct)).Revision);
        Assert.Equal("accepted", Assert.Single((await EngineAsync(a, ct)).Cards).Decision);
        Assert.Equal(program.Revision, (await ProgramAsync(a, program, ct)).Revision);
        Assert.Null((await LogAsync(a, ct)).Active);
        var started = await ApplyWorkoutAsync(a, start, ct);
        var adjustment = Assert.Single(started.Plan!.Adjustments!);
        Assert.Equal(card.Id, adjustment.CardId);
        Assert.Equal(50m, started.Plan.Day.Items[0].Sets[1].Weight);
        Assert.Equal(20m, started.Data.Entries[0].Sets[0].Weight);
        Assert.Equal(52.5m, started.Data.Entries[0].Sets[1].Weight);
        Assert.All(started.Data.Entries[0].Sets, set => Assert.False(set.Done));
        await ApplyWorkoutAsync(a, start, ct);
        var applied = await EngineAsync(a, ct);
        Assert.Equal(accepted.Revision + 1, applied.Revision);
        Assert.Equal("applied", Assert.Single(applied.Cards).Decision);
        Assert.Equal(started.Id, applied.Cards[0].SessionId);
        var replay = await ApplyEngineAsync(a, accept, ct, applied: accepted.Revision);
        Assert.Equal(applied.Revision, replay.Revision);
        using var injection = await SendWorkoutAsync(a, Next(started, "save") with { AdjustmentIds = [card.Id] }, ct);
        Assert.Equal(HttpStatusCode.BadRequest, injection.StatusCode);
        var changed = started.Data.Entries[0].Sets;
        changed[1] = changed[1] with { Done = true, Weight = 50 };
        var completed = await ApplyWorkoutAsync(a, Next(started, "finish"), ct);
        Assert.Equal(50m, completed.Data.Entries[0].Sets[1].Weight);
        Assert.Equal(52.5m, Assert.Single(completed.Plan!.Adjustments!).Weight);
        var next = await ProgramAsync(a, program, ct);
        Assert.Equal(program.Version, next.Version);
        Assert.Equal(50m, next.Plan.Blocks[0].Days[0].Items[0].Sets[1].Weight);
        using var reused = await SendWorkoutAsync(a, Launch(next) with { AdjustmentIds = [card.Id] }, ct);
        Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
        Assert.Contains("adjustment_changed", await reused.Content.ReadAsStringAsync(ct));
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ChangedSourceOrEquipmentBlocksAStaleSuggestionBeforeAndAfterAcceptance() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var (program, gym, book) = await SuggestionAsync(a, ct);
            var card = Assert.Single(book.Cards);
            var source = (await LogAsync(a, ct)).History[0];
            await ApplyWorkoutAsync(a, Next(source, "revise", source.Data with { Notes = "new revision" }), ct);
            var outdated = Assert.Single((await EngineAsync(a, ct)).Cards);
            Assert.Equal("expired", outdated.Decision);
            Assert.Equal(card.Result.ProposedWeight, outdated.Result.ProposedWeight);
            using var refused = await SendEngineAsync(a, Decide(book.Revision, card.Id), ct);
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);

            var next = await ApplyEngineAsync(a, Evaluate(book.Revision, program, gym.Id), ct);
            var current = Assert.Single(next.Cards, c => c.Decision == "open");
            var accepted = await ApplyEngineAsync(a, Decide(next.Revision, current.Id), ct);
            var chosen = Assert.Single(accepted.Cards, c => c.Decision == "accepted");
            await a.SaveAsync<Gym>($"gyms/{gym.Id}", Grid("Revised"), ct);
            var afterEdit = await EngineAsync(a, ct);
            Assert.All(afterEdit.Cards, c => Assert.Equal("expired", c.Decision));
            using var rejected = await SendWorkoutAsync(a, Adjusted(program, chosen), ct);
            Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
            Assert.Contains("adjustment_changed", await rejected.Content.ReadAsStringAsync(ct));
            Assert.Equal(program.Revision, (await ProgramAsync(a, program, ct)).Revision);
            Assert.Null((await LogAsync(a, ct)).Active);
            var standard = await ApplyWorkoutAsync(a, Launch(program), ct);
            Assert.Null(standard.Plan!.Adjustments);
            Assert.Equal(50m, standard.Data.Entries[0].Sets[1].Weight);
            await ApplyWorkoutAsync(a, Next(standard, "discard"), ct);
            Assert.All((await EngineAsync(a, ct)).Cards, c => Assert.Equal("expired", c.Decision));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task AdjustedRepsCanBeRejectedAndManualModeRetainsTheOriginalFacts() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var (program, gym, book) = await SuggestionAsync(a, ct, reps: 7);
            var original = JsonSerializer.Serialize((await LogAsync(a, ct)).History);
            var card = Assert.Single(book.Cards);
            Assert.Equal("addRep", card.Result.Reason);
            Assert.Equal(new[] { 8, 8 }, card.Result.ProposedReps);
            using var invalid = await SendEngineAsync(a, Decide(book.Revision, card.Id, 52.5m), ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            var accepted = await ApplyEngineAsync(a, Decide(book.Revision, card.Id), ct);
            var approved = Assert.Single(accepted.Cards);
            var rejected = await ApplyEngineAsync(a, Decide(accepted.Revision, card.Id, action: "reject"), ct);
            Assert.Equal("rejected", Assert.Single(rejected.Cards).Decision);
            using var blocked = await SendWorkoutAsync(a, Adjusted(program, approved), ct);
            Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
            var evaluate = Evaluate(rejected.Revision, program, gym.Id) with
            {
                Options = new("double", 5, null, null, null, null)
            };
            var reevaluated = await ApplyEngineAsync(a, evaluate, ct);
            var fresh = Assert.Single(reevaluated.Cards, c => c.Decision == "open");
            accepted = await ApplyEngineAsync(a, Decide(reevaluated.Revision, fresh.Id), ct);
            var manual = await ApplyEngineAsync(a, Mode(accepted.Revision, "manual"), ct);
            Assert.Equal("manual", manual.Mode);
            Assert.Contains(manual.Cards, c => c.Id == fresh.Id && c.Decision == "expired");
            Assert.Equal(original, JsonSerializer.Serialize((await LogAsync(a, ct)).History));
            var adaptive = await ApplyEngineAsync(a, Mode(manual.Revision), ct);
            reevaluated = await ApplyEngineAsync(a,
                evaluate with { BaseRevision = adaptive.Revision, OperationId = Guid.NewGuid() }, ct);
            fresh = Assert.Single(reevaluated.Cards, c => c.Decision == "open");
            accepted = await ApplyEngineAsync(a, Decide(reevaluated.Revision, fresh.Id), ct);
            var session = await ApplyWorkoutAsync(a,
                Adjusted(program, Assert.Single(accepted.Cards, c => c.Decision == "accepted")), ct);
            Assert.Equal(new int?[] { 6, 8, 8 }, session.Data.Entries[0].Sets.Select(s => s.Reps));
            Assert.Equal(6, session.Plan!.Day.Items[0].Sets[1].RepsMin);
            Assert.Equal(original, JsonSerializer.Serialize((await LogAsync(a, ct)).History));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task EngineBookKeepsPendingAcceptancesBeyondTheFortyRecentDecisions() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var (program, _, book) = await SuggestionAsync(a, ct);
            var card = Assert.Single(book.Cards);
            var result = await ApplyEngineAsync(a, Decide(book.Revision, card.Id, 52.5m), ct);
            var later = await ApplyProgramAsync(a, Edit(program, "copy"), ct);
            for (var i = 0; i < 41; i++)
                result = await ApplyEngineAsync(a, Evaluate(result.Revision, later, null), ct);
            Assert.Equal(41, result.Cards.Length);
            Assert.Equal(41, result.Cards.Select(c => c.Id).Distinct().Count());
            Assert.Equal(card.Id, Assert.Single(result.Cards, c => c.Decision == "accepted").Id);
            Assert.Equal("open", result.Cards[0].Decision);
            Assert.Equal(result.Cards[0].Id, (await EngineAsync(a, ct)).Cards[0].Id);
            await ApplyProgramAsync(a, Publish(program.Plan with { Name = "Updated" }, program), ct);
            var refreshed = await EngineAsync(a, ct);
            Assert.Equal(40, refreshed.Cards.Length);
            Assert.DoesNotContain(refreshed.Cards, c => c.Decision == "accepted");
        });
}
