using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using EnixFit.Identity;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed class OfflineContractTests
{
    [Fact]
    public async Task PrivateReadsAreProtectedAndClientTimeIsOptionalInTheContract()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var paths = schema.RootElement.GetProperty("paths");
        foreach (var path in new[] { "/api/v1/offline/access", "/api/v1/training/{id}" })
        {
            var get = paths.GetProperty(path).GetProperty("get");
            Assert.True(get.GetProperty("security")[0].TryGetProperty("Session", out _));
            using var denied = await client.GetAsync(path.Replace("{id}", Guid.NewGuid().ToString()), ct);
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            Assert.True(denied.Headers.CacheControl?.NoStore);
        }
        var parameters = paths.GetProperty("/api/v1/training/{id}").GetProperty("get").GetProperty("parameters");
        Assert.Contains(parameters.EnumerateArray(), entry =>
            entry.GetProperty("name").GetString() == "X-Expected-Actor" &&
            entry.GetProperty("required").GetBoolean());
        var schemas = schema.RootElement.GetProperty("components").GetProperty("schemas");
        var command = schemas.GetProperty("WorkoutCommand");
        Assert.DoesNotContain(command.GetProperty("required").EnumerateArray(), p => p.GetString() == "occurredAt");
        var occurrence = command.GetProperty("properties").GetProperty("occurredAt");
        Assert.Equal("date-time", occurrence.GetProperty("format").GetString());
        Assert.Contains(occurrence.GetProperty("type").EnumerateArray(), p => p.GetString() == "string");
        Assert.Contains(occurrence.GetProperty("type").EnumerateArray(), p => p.GetString() == "null");
        Assert.Equal(4, schemas.GetProperty("OfflineAccess").GetProperty("required").GetArrayLength());
    }

    [Fact]
    public void R02_LegacySetWithoutSkipKeepsItsOriginalReceiptAndAcceptsNull()
    {
        var entry = new WorkoutEntry(Guid.NewGuid(), Guid.NewGuid(), 0, "", [ExampleSet()]);
        var command = Start() with { Action = "save", BaseRevision = 1, Data = new("A", "", [entry], null, 0) };
        var legacy = JsonSerializer.SerializeToNode(command, JsonSerializerOptions.Web)!;
        var row = legacy["data"]!["entries"]![0]!["sets"]![0]!.AsObject();
        Assert.False(row.ContainsKey("skipped"));
        var fingerprint = SHA256.HashData(Encoding.UTF8.GetBytes(legacy.ToJsonString()));
        row["skipped"] = null;
        var explicitNull = legacy.Deserialize<WorkoutCommand>(JsonSerializerOptions.Web)!;
        Assert.Equal(fingerprint, CommandFingerprint.Compute(explicitNull));
        row["skipped"] = true;
        var skipped = legacy.Deserialize<WorkoutCommand>(JsonSerializerOptions.Web)!;
        Assert.NotEqual(fingerprint, CommandFingerprint.Compute(skipped));
    }

    [Fact]
    public void NullOccurrencePreservesTheExactStageFiveReceiptHash()
    {
        var command = Start() with
        {
            SessionId = Guid.Parse("64b00c13-810c-4c93-b714-b64ccfb4e191"),
            OperationId = Guid.Parse("ebbec4ad-3ceb-4422-ab54-e8f763ec8846"),
            Data = new("A", "", [], null, 0)
        };
        const string legacy = """{"sessionId":"64b00c13-810c-4c93-b714-b64ccfb4e191","operationId":"ebbec4ad-3ceb-4422-ab54-e8f763ec8846","baseRevision":0,"action":"start","timeZone":"Asia/Irkutsk","unit":"kg","repeatedFrom":null,"data":{"title":"A","notes":"","entries":[],"restUntil":null,"restLeftMs":0}}""";
        Assert.Equal(SHA256.HashData(Encoding.UTF8.GetBytes(legacy)), CommandFingerprint.Compute(command));
        Assert.NotEqual(CommandFingerprint.Compute(command),
            CommandFingerprint.Compute(command with { OccurredAt = DateTimeOffset.UnixEpoch }));
    }
}

public sealed partial class PostgresTests
{
    private static async Task<OfflineAccess> AccessAsync(HttpClient client, CancellationToken ct)
    {
        using var response = await client.GetAsync("/api/v1/offline/access", ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return (await response.Content.ReadFromJsonAsync<OfflineAccess>(ct))!;
    }

    private static async Task<HttpResponseMessage> GetWorkoutAsync(LibraryOwner actor, Guid id, CancellationToken ct,
        Guid? expected = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"/api/v1/training/{id}");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public async Task OfflineWindowDoesNotSlideAndReloginCanUploadAnOlderWorkout()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(ct);
        await using var scope = app.Services.CreateAsyncScope();
        var identity = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        var training = scope.ServiceProvider.GetRequiredService<TrainingStore>();
        using var client = Browser(app);
        var body = new { email = $"{Guid.NewGuid():N}@example.invalid", password = Guid.NewGuid().ToString("N") };
        try
        {
            var signup = await CsrfAsync(client, ct);
            using var registered = await SendAsync(client, "auth/register", signup.Token, body, ct);
            Assert.Equal(HttpStatusCode.OK, registered.StatusCode);
            var user = (await registered.Content.ReadFromJsonAsync<Profile>(ct))!;
            var first = await AccessAsync(client, ct);
            Assert.Equal(user.Id, first.UserId);
            Assert.Equal(first.SignedInAt.AddHours(24), first.ValidUntil);
            Assert.InRange(first.ServerTime, first.SignedInAt, first.ValidUntil);
            var second = await AccessAsync(client, ct);
            Assert.Equal(first.SignedInAt, second.SignedInAt);
            Assert.Equal(first.ValidUntil, second.ValidUntil);

            // Simulate an online session that has survived cookie renewal for two days.
            var originalStart = first.SignedInAt.AddDays(-2);
            await identity.Sessions.Where(row => row.UserId == user.Id).ExecuteUpdateAsync(set => set
                .SetProperty(row => row.SignedInAt, originalStart)
                .SetProperty(row => row.ExpiresAt, originalStart.AddDays(14)), ct);
            var expired = await AccessAsync(client, ct);
            Assert.Equal(originalStart.AddHours(24), expired.ValidUntil);
            Assert.True(expired.ServerTime > expired.ValidUntil);
            var oldCsrf = await CsrfAsync(client, ct);
            using var logout = await SendAsync(client, "auth/logout", oldCsrf.Token, null, ct);
            Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
            using var noAccess = await client.GetAsync("/api/v1/offline/access", ct);
            Assert.Equal(HttpStatusCode.Unauthorized, noAccess.StatusCode);
            Assert.True(noAccess.Headers.CacheControl?.NoStore);
            var anonymous = await CsrfAsync(client, ct);
            using var login = await SendAsync(client, "auth/login", anonymous.Token, body, ct);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            var renewed = await AccessAsync(client, ct);
            Assert.Equal(user.Id, renewed.UserId);
            Assert.True(renewed.SignedInAt > expired.ValidUntil);
            Assert.Equal(renewed.SignedInAt.AddHours(24), renewed.ValidUntil);

            var owner = new LibraryOwner(client, user.Id, (await CsrfAsync(client, ct)).Token);
            var exercise = (await owner.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var startAt = DateTimeOffset.FromUnixTimeMilliseconds(originalStart.AddHours(1).ToUnixTimeMilliseconds());
            var start = Start() with { OccurredAt = startAt };
            var opened = await ApplyWorkoutAsync(owner, start, ct);
            Assert.Equal(startAt, opened.StartedAt);
            var set = ExampleSet() with { Reps = 3, Done = true };
            var entry = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "", [set]);
            var data = opened.Data with { Entries = [entry], RestUntil = startAt.AddMinutes(2) };
            var save = Next(opened, "save", data) with { OccurredAt = startAt.AddSeconds(35) };
            var saved = await ApplyWorkoutAsync(owner, save, ct);
            var pause = Next(saved, "pause") with { OccurredAt = startAt.AddMinutes(1) };
            var paused = await ApplyWorkoutAsync(owner, pause, ct);
            Assert.Equal(pause.OccurredAt, paused.PausedAt);
            Assert.Equal(60_000, paused.Data.RestLeftMs);
            var resume = Next(paused, "resume") with { OccurredAt = startAt.AddMinutes(3) };
            var resumed = await ApplyWorkoutAsync(owner, resume, ct);
            Assert.Equal(120_000L, resumed.PausedMs);
            Assert.Equal(startAt.AddMinutes(4), resumed.Data.RestUntil);
            var finish = Next(resumed, "finish") with { OccurredAt = startAt.AddMinutes(7) };
            var closed = await ApplyWorkoutAsync(owner, finish, ct);
            Assert.Equal(finish.OccurredAt, closed.FinishedAt);
            var replay = await ApplyWorkoutAsync(owner, save, ct, applied: 2);
            Assert.Equal(closed.Revision, replay.Revision);
            var receipts = await training.Operations.AsNoTracking().Where(r => r.OwnerId == user.Id)
                .OrderBy(r => r.Revision).ToArrayAsync(ct);
            Assert.Equal(5, receipts.Length);
            Assert.Equal(save.OccurredAt, receipts[1].OccurredAt);
            Assert.All(receipts, row => Assert.True(row.AppliedAt > row.OccurredAt.AddHours(24)));
            var stored = await training.Sessions.AsNoTracking().SingleAsync(s => s.OwnerId == user.Id, ct);
            Assert.Equal(save.OccurredAt, stored.ReadContent().CompletedSets[set.Id]);
        }
        finally
        {
            await identity.Users.Where(user => user.Email == body.email).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ConflictReadRequiresTheOriginalActorAndReturnsCancellationMarkers() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var opened = await ApplyWorkoutAsync(a, Start(), ct);
            using var missing = await a.Client.GetAsync($"/api/v1/training/{opened.Id}", ct);
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
            using var mismatch = await GetWorkoutAsync(a, opened.Id, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
            using var foreign = await GetWorkoutAsync(b, opened.Id, ct);
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
            using var current = await GetWorkoutAsync(a, opened.Id, ct);
            Assert.Equal(HttpStatusCode.OK, current.StatusCode);
            Assert.Equal("active", (await current.Content.ReadFromJsonAsync<WorkoutSession>(ct))!.Status);
            var cancelled = await ApplyWorkoutAsync(a, Next(opened, "discard"), ct);
            using var result = await GetWorkoutAsync(a, opened.Id, ct);
            Assert.Equal(HttpStatusCode.OK, result.StatusCode);
            var marker = (await result.Content.ReadFromJsonAsync<WorkoutSession>(ct))!;
            Assert.Equal("discarded", marker.Status);
            Assert.Equal(cancelled.Revision, marker.Revision);
            Assert.Empty(marker.Data.Title);
            Assert.Empty(marker.Data.Entries);
            using var hidden = await GetWorkoutAsync(b, opened.Id, ct);
            Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ChronologyCannotBypassRevisionsAndInvalidTimesLeaveNoReceipt() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var t = DateTimeOffset.UtcNow.AddDays(-3);
            var start = Start() with { OccurredAt = t };
            var invalid = JsonSerializer.SerializeToNode(start, JsonSerializerOptions.Web)!;
            foreach (var time in new[] { "2026-01-01T10:00:00", "2026-01-01T10:00:00+02:00",
                         "0001-01-01T00:00:00Z", DateTimeOffset.UtcNow.AddMinutes(10).ToString("O") })
            {
                invalid["occurredAt"] = time;
                using var rejected = await SendWorkoutAsync(a, invalid, ct);
                Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            }
            var opened = await ApplyWorkoutAsync(a, start, ct);
            using var changed = await SendWorkoutAsync(a, start with { OccurredAt = t.AddSeconds(1) }, ct);
            Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
            Assert.Contains("operation_reused", await changed.Content.ReadAsStringAsync(ct));
            var next = Next(opened, "save") with { OccurredAt = t.AddMinutes(1) };
            var saved = await ApplyWorkoutAsync(a, next, ct);
            var rollback = Next(saved, "save") with { OccurredAt = t };
            using var denied = await SendWorkoutAsync(a, rollback, ct);
            Assert.Equal(HttpStatusCode.Conflict, denied.StatusCode);
            Assert.Contains("out_of_order", await denied.Content.ReadAsStringAsync(ct));
            var newer = await ApplyWorkoutAsync(a, rollback with { OccurredAt = next.OccurredAt }, ct);
            Assert.Equal(3, newer.Revision);
            var oldAck = await ApplyWorkoutAsync(a, next, ct, applied: 2);
            Assert.Equal(newer.Revision, oldAck.Revision);
            var dependent = Next(saved, "pause") with { OccurredAt = t.AddMinutes(3) };
            using var conflict = await SendWorkoutAsync(a, dependent, ct);
            Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
            Assert.Contains("stale_revision", await conflict.Content.ReadAsStringAsync(ct));
            var advanced = await ApplyWorkoutAsync(a, Next(newer, "pause") with
            {
                OccurredAt = DateTimeOffset.UtcNow.AddMinutes(2)
            }, ct);
            var resumed = await ApplyWorkoutAsync(a, Next(advanced, "resume"), ct);
            Assert.Equal(0L, resumed.PausedMs);
            Assert.Equal(5, resumed.Revision);
        });
}
