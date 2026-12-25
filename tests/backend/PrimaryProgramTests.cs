using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Programs;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string PrimaryPath = "/api/v1/programs/primary";

    [Fact]
    public async Task R01_PrimaryProgramContractIsPrivateAndIndependentOfPlanVersions()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        var book = models.GetProperty("ProgramBook");
        var properties = book.GetProperty("properties");
        Assert.True(properties.TryGetProperty("primaryProgramId", out _));
        Assert.True(properties.TryGetProperty("primaryRevision", out var revision));
        Assert.False(revision.TryGetProperty("default", out _));
        Assert.DoesNotContain(book.GetProperty("required").EnumerateArray(),
            p => p.GetString() is "primaryProgramId" or "primaryRevision");
        Assert.False(models.GetProperty("ProgramView").GetProperty("properties").TryGetProperty("primaryRevision", out _));
        var post = schema.RootElement.GetProperty("paths").GetProperty(PrimaryPath).GetProperty("post");
        Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
        var headers = post.GetProperty("parameters").EnumerateArray().Where(param =>
            param.GetProperty("required").GetBoolean()).Select(param => param.GetProperty("name").GetString()).ToArray();
        Assert.Contains("X-CSRF-TOKEN", headers);
        Assert.Contains("X-Expected-Actor", headers);
        using var denied = await client.PostAsJsonAsync(PrimaryPath, new { }, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
    }

    private static async Task<HttpResponseMessage> SendPrimaryAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, PrimaryPath);
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<ProgramBook> PrimaryBookAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var response = await actor.Client.GetAsync("/api/v1/programs", ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var book = (await response.Content.ReadFromJsonAsync<ProgramBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    private static async Task<ProgramBook> SelectPrimaryAsync(LibraryOwner actor, PrimaryProgramCommand command,
        CancellationToken ct)
    {
        using var response = await SendPrimaryAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        Assert.Equal((command.BaseRevision + 1).ToString(),
            Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        var book = (await response.Content.ReadFromJsonAsync<ProgramBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R01_PrimaryProgramIsOwnerScopedAndCommandsRejectForgedOrAmbiguousInput() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var empty = await PrimaryBookAsync(a, ct);
            Assert.Empty(empty.Programs);
            Assert.Null(empty.PrimaryProgramId);
            Assert.Equal(0, empty.PrimaryRevision);
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var plan = await ApplyProgramAsync(a, Publish(ExamplePlan(exercise)), ct);
            var command = new PrimaryProgramCommand(Guid.NewGuid(), 0, plan.Id);
            using var csrf = await SendPrimaryAsync(a, command, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var switched = await SendPrimaryAsync(a, command, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, switched.StatusCode);
            using var foreign = await SendPrimaryAsync(b, command, ct);
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
            using var missing = await SendPrimaryAsync(a, command with { ProgramId = Guid.NewGuid() }, ct);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
            object[] invalid =
            [
                command with { OperationId = Guid.Empty },
                command with { ProgramId = Guid.Empty },
                command with { BaseRevision = -1 },
                new { command.OperationId, command.BaseRevision },
                new { command.OperationId, command.ProgramId, BaseRevision = "0" },
                new { command.OperationId, command.ProgramId, command.BaseRevision, OwnerId = b.Id }
            ];
            foreach (var payload in invalid)
            {
                using var bad = await SendPrimaryAsync(a, payload, ct);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
                Assert.False(bad.Headers.Contains("X-Operation-Id"));
            }
            using var noSelection = await SendPrimaryAsync(a, command with { ProgramId = null }, ct);
            Assert.Equal(HttpStatusCode.Conflict, noSelection.StatusCode);
            var selected = await SelectPrimaryAsync(a, command, ct);
            Assert.Equal(plan.Id, selected.PrimaryProgramId);
            Assert.Equal(1, selected.PrimaryRevision);
            var other = await PrimaryBookAsync(b, ct);
            Assert.Null(other.PrimaryProgramId);
            Assert.Equal(0, other.PrimaryRevision);
            Assert.Empty(other.Programs);
            using var collision = await SendProgramAsync(a, Edit(plan, "copy") with
            {
                OperationId = command.OperationId
            }, ct);
            Assert.Equal(HttpStatusCode.Conflict, collision.StatusCode);
            Assert.Contains("operation_reused", await collision.Content.ReadAsStringAsync(ct));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R01_ConcurrentPinsReplayCurrentSelectionAndClearingNeverResetsTheRevision() =>
        WithOwnersAsync(async (actor, _, ct) =>
        {
            var exercise = (await actor.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var first = await ApplyProgramAsync(actor, Publish(ExamplePlan(exercise)), ct);
            var second = await ApplyProgramAsync(actor, Edit(first, "copy"), ct);
            var before = JsonSerializer.Serialize(await ProgramsAsync(actor, ct));
            var pin = new PrimaryProgramCommand(Guid.NewGuid(), 0, first.Id);
            var duplicate = await Task.WhenAll(SelectPrimaryAsync(actor, pin, ct), SelectPrimaryAsync(actor, pin, ct));
            Assert.All(duplicate, result =>
            {
                Assert.Equal(1, result.PrimaryRevision);
                Assert.Equal(first.Id, result.PrimaryProgramId);
            });
            using var collision = await SendPrimaryAsync(actor, pin with { ProgramId = second.Id }, ct);
            Assert.Equal(HttpStatusCode.Conflict, collision.StatusCode);
            Assert.Contains("operation_reused", await collision.Content.ReadAsStringAsync(ct));
            var update = new PrimaryProgramCommand(Guid.NewGuid(), 1, second.Id);
            var clear = new PrimaryProgramCommand(Guid.NewGuid(), 1, null);
            var responses = await Task.WhenAll(SendPrimaryAsync(actor, update, ct), SendPrimaryAsync(actor, clear, ct));
            using var accepted = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
            using var stale = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
            Assert.Contains("stale_revision", await stale.Content.ReadAsStringAsync(ct));
            var winner = (await accepted.Content.ReadFromJsonAsync<ProgramBook>(ct))!;
            var replay = await SelectPrimaryAsync(actor, pin, ct);
            Assert.Equal(2, replay.PrimaryRevision);
            Assert.Equal(winner.PrimaryProgramId, replay.PrimaryProgramId);
            Assert.NotEqual(first.Id, replay.PrimaryProgramId);
            if (winner.PrimaryProgramId != null)
                winner = await SelectPrimaryAsync(actor, new(Guid.NewGuid(), 2, null), ct);
            Assert.Null(winner.PrimaryProgramId);
            Assert.Equal(winner.PrimaryRevision, (await PrimaryBookAsync(actor, ct)).PrimaryRevision);
            using var old = await SendPrimaryAsync(actor, pin with { OperationId = Guid.NewGuid() }, ct);
            Assert.Equal(HttpStatusCode.Conflict, old.StatusCode);
            var current = await SelectPrimaryAsync(actor, new(Guid.NewGuid(), winner.PrimaryRevision, second.Id), ct);
            Assert.Equal(second.Id, current.PrimaryProgramId);
            Assert.Equal(before, JsonSerializer.Serialize(current.Programs));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R01_FreePinPreservesAnActiveSnapshotAndTracksIndependentProgramRevisions() =>
        WithTierOwnerAsync(async (_, actor, ct) =>
        {
            var bench = (await actor.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var a = await ApplyProgramAsync(actor, Publish(ExamplePlan(bench)), ct);
            var b = await ApplyProgramAsync(actor, Edit(a, "copy"), ct);
            await SelectPrimaryAsync(actor, new(Guid.NewGuid(), 0, a.Id), ct);
            var workout = await ApplyWorkoutAsync(actor, Launch(a), ct);
            var running = await ProgramAsync(actor, a, ct);
            var choice = await SelectPrimaryAsync(actor, new(Guid.NewGuid(), 1, b.Id), ct);
            Assert.Equal(b.Id, choice.PrimaryProgramId);
            Assert.Equal(2, choice.PrimaryRevision);
            Assert.Equal(JsonSerializer.Serialize(running), JsonSerializer.Serialize(choice.Programs.Single(p => p.Id == a.Id)));
            var active = (await LogAsync(actor, ct)).Active!;
            Assert.Equal(JsonSerializer.Serialize(workout.Plan), JsonSerializer.Serialize(active.Plan));
            var updated = await ApplyProgramAsync(actor, Publish(b.Plan with { Name = "Plan B" }, b), ct);
            var done = await ApplyWorkoutAsync(actor, Complete(workout), ct);
            Assert.Equal(a.Id, done.Plan!.Reference.ProgramId);
            var restored = await PrimaryBookAsync(actor, ct);
            Assert.Equal(b.Id, restored.PrimaryProgramId);
            Assert.Equal(2, restored.PrimaryRevision);
            Assert.Equal(updated.Version, restored.Programs.Single(p => p.Id == b.Id).Version);
        });
}
