using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using EnixFit.Exercises;
using EnixFit.Training;
using Xunit;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task<HttpResponseMessage> SendWorkoutAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/training/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<WorkoutSession> ApplyWorkoutAsync(LibraryOwner actor, WorkoutCommand command,
        CancellationToken ct, int? applied = null)
    {
        using var response = await SendWorkoutAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var workout = (await response.Content.ReadFromJsonAsync<WorkoutSession>(ct))!;
        Assert.Equal(command.SessionId, workout.Id);
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        Assert.Equal((applied ?? workout.Revision).ToString(),
            Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        return workout;
    }

    private static async Task<TrainingLog> LogAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var response = await actor.Client.GetAsync("/api/v1/training", ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var log = (await response.Content.ReadFromJsonAsync<TrainingLog>(ct))!;
        Assert.Equal(actor.Id, log.UserId);
        return log;
    }

    private static WorkoutCommand Next(WorkoutSession session, string action, WorkoutData? data = null) =>
        new(session.Id, Guid.NewGuid(), session.Revision, action, session.TimeZone,
            session.Unit, session.RepeatedFrom, data ?? session.Data);

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task TrainingIsPrivateAndRequiresTheOriginalActor() => WithOwnersAsync(async (a, b, ct) =>
    {
        var custom = await a.SaveAsync<Exercise>("exercises",
            new NewExercise("Моя тяга", "back", "machine", "pull", "total", ""), ct);
        var entry = new WorkoutEntry(Guid.NewGuid(), custom.Id, 0, "Контроль", [ExampleSet()]);
        var command = Start();
        command = command with { Data = command.Data with { Entries = [entry] } };
        using var mismatch = await SendWorkoutAsync(a, command, ct, b.Id);
        Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
        using var noCsrf = await SendWorkoutAsync(a, command, ct, csrf: false);
        Assert.Equal(HttpStatusCode.Forbidden, noCsrf.StatusCode);
        using var forged = await SendWorkoutAsync(a, new
        {
            command.SessionId,
            command.OperationId,
            command.BaseRevision,
            command.Action,
            command.TimeZone,
            command.Unit,
            command.RepeatedFrom,
            command.Data,
            userId = b.Id
        }, ct);
        Assert.Equal(HttpStatusCode.BadRequest, forged.StatusCode);
        using var forbiddenExercise = await SendWorkoutAsync(b, command, ct);
        Assert.Equal(HttpStatusCode.NotFound, forbiddenExercise.StatusCode);
        var started = await ApplyWorkoutAsync(a, command, ct);
        Assert.Equal("Моя тяга", Assert.Single(started.Snapshots).Ru);
        using var foreign = await SendWorkoutAsync(b, Next(started, "save"), ct);
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        Assert.DoesNotContain("Моя тяга", await foreign.Content.ReadAsStringAsync(ct));
        var other = await LogAsync(b, ct);
        Assert.Null(other.Active);
        Assert.Empty(other.History);
        var independent = await ApplyWorkoutAsync(b, Start() with
        {
            SessionId = command.SessionId,
            OperationId = command.OperationId
        }, ct);
        Assert.Empty(independent.Snapshots);
        Assert.Single((await LogAsync(a, ct)).Active!.Snapshots);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ConcurrentStartsAndRetriesCannotOverwriteNewerData() => WithOwnersAsync(async (a, _, ct) =>
    {
        var start = Start();
        var attempts = await Task.WhenAll(ApplyWorkoutAsync(a, start, ct), ApplyWorkoutAsync(a, start, ct));
        Assert.All(attempts, session => Assert.Equal(1, session.Revision));
        var first = attempts[0];
        using var duplicate = await SendWorkoutAsync(a, Start(), ct);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        using var reused = await SendWorkoutAsync(a, start with { Data = first.Data with { Notes = "new" } }, ct);
        Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
        Assert.Contains("operation_reused", await reused.Content.ReadAsStringAsync(ct));

        var saveA = Next(first, "save", first.Data with { Notes = "A" });
        var saveB = Next(first, "save", first.Data with { Notes = "B" });
        var results = await Task.WhenAll(SendWorkoutAsync(a, saveA, ct), SendWorkoutAsync(a, saveB, ct));
        using var winner = Assert.Single(results, response => response.IsSuccessStatusCode);
        using var loser = Assert.Single(results, response => response.StatusCode == HttpStatusCode.Conflict);
        Assert.Contains("stale_revision", await loser.Content.ReadAsStringAsync(ct));
        var saved = (await winner.Content.ReadFromJsonAsync<WorkoutSession>(ct))!;
        var replay = await ApplyWorkoutAsync(a, start, ct, applied: 1);
        Assert.Equal(2, replay.Revision);
        Assert.Equal(saved.Data.Notes, replay.Data.Notes);

        using var changed = await SendWorkoutAsync(a, Next(replay, "save") with { Unit = "lb" }, ct);
        Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
        var discarded = await ApplyWorkoutAsync(a, Next(replay, "discard"), ct);
        Assert.Equal("discarded", discarded.Status);
        Assert.Empty(discarded.Data.Notes);
        Assert.Empty(discarded.Data.Entries);
        Assert.Empty(discarded.Snapshots);
        var cancelled = await ApplyWorkoutAsync(a, start, ct, applied: 1);
        Assert.Equal("discarded", cancelled.Status);
        Assert.Empty(cancelled.Data.Title);
        var log = await LogAsync(a, ct);
        Assert.Null(log.Active);
        Assert.Empty(log.History);
        using var stale = await SendWorkoutAsync(a, Next(discarded, "resume", replay.Data), ct);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);

        var starts = await Task.WhenAll(SendWorkoutAsync(a, Start(), ct), SendWorkoutAsync(a, Start(), ct));
        using var sole = Assert.Single(starts, response => response.StatusCode == HttpStatusCode.OK);
        using var denied = Assert.Single(starts, response => response.StatusCode == HttpStatusCode.Conflict);
        Assert.Contains("already_active", await denied.Content.ReadAsStringAsync(ct));
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task TrainingRejectsInvalidMeasuresWithoutAdvancingRevision() => WithOwnersAsync(async (a, _, ct) =>
    {
        var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
        var started = await ApplyWorkoutAsync(a, Start(), ct);
        var set = ExampleSet() with { Reps = 3, Weight = 12.50m, Done = true };
        var entry = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "", [set]);
        var save = Next(started, "save", started.Data with { Entries = [entry] });
        var invalid = JsonSerializer.SerializeToNode(save, JsonSerializerOptions.Web)!;
        var fields = invalid["data"]!["entries"]![0]!["sets"]![0]!;
        foreach (var value in new JsonNode?[] { null, "12", 1.0001m, -1 })
        {
            fields["weight"] = value;
            using var refused = await SendWorkoutAsync(a, invalid, ct);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        }
        Assert.Equal(1, (await LogAsync(a, ct)).Active!.Revision);
        var accepted = await ApplyWorkoutAsync(a, save, ct);
        var equivalent = save with
        {
            Data = save.Data with { Entries = [entry with { Sets = [set with { Weight = 12.5m }] }] }
        };
        Assert.Equal(accepted.Revision, (await ApplyWorkoutAsync(a, equivalent, ct)).Revision);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task HistoryIsBoundedAndDoesNotEvictTheActiveSession() => WithOwnersAsync(async (a, _, ct) =>
    {
        var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
        var set = ExampleSet() with { Reps = 1, Done = true };
        var entry = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "", [set]);
        for (var i = 0; i < 51; i++)
        {
            var opened = await ApplyWorkoutAsync(a, Start(), ct);
            await ApplyWorkoutAsync(a, Next(opened, "finish", opened.Data with { Entries = [entry] }), ct);
        }
        var current = await ApplyWorkoutAsync(a, Start(), ct);
        var log = await LogAsync(a, ct);
        Assert.Equal(current.Id, log.Active?.Id);
        Assert.Equal(50, log.History.Length);
        Assert.Equal(50, log.History.Select(row => row.Id).Distinct().Count());
        Assert.All(log.History, row => Assert.Equal("completed", row.Status));
        Assert.Equal(log.History.OrderByDescending(row => row.FinishedAt), log.History);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FinishingAndRevisingPreserveSnapshotsOrderAndDistinctSetAttributes() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var library = await a.ReadAsync(ct);
            var weighted = library.Exercises.First(row => row.Load == "perDumbbell");
            var body = library.Exercises.First(row => row.Load == "bodyweight");
            var start = await ApplyWorkoutAsync(a, Start(), ct);
            var warmup = ExampleSet() with { Kind = "warmup", Weight = 2.5m, Reps = 10, Done = true };
            var work = ExampleSet() with
            {
                Role = "top",
                Structure = "drop",
                Side = "left",
                Amrap = true,
                Segments = [new(10.125m, 5, 0), new(5m, 4, 15)],
                Rir = 0,
                Rpe = 9.5m,
                Notes = "Примечание",
                Done = true
            };
            var one = new WorkoutEntry(Guid.NewGuid(), weighted.Id, 1, "Нагрузка", [warmup, work, ExampleSet()]);
            var two = new WorkoutEntry(Guid.NewGuid(), body.Id, 1, "", [ExampleSet() with
            {
                DurationSeconds = 120,
                DistanceMeters = 55.125m,
                Done = true
            }]);
            var data = start.Data with { Entries = [one, two], RestLeftMs = 60_000 };
            var saved = await ApplyWorkoutAsync(a, Next(start, "save", data), ct);
            Assert.NotNull(saved.Data.RestUntil);
            var paused = await ApplyWorkoutAsync(a, Next(saved, "pause"), ct);
            Assert.Equal("paused", paused.Status);
            Assert.Null(paused.Data.RestUntil);
            Assert.True(paused.Data.RestLeftMs > 0);
            using var refused = await SendWorkoutAsync(a, Start(), ct);
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            var resumed = await ApplyWorkoutAsync(a, Next(paused, "resume"), ct);
            Assert.NotNull(resumed.Data.RestUntil);
            var reordered = await ApplyWorkoutAsync(a, Next(resumed, "pause", data with { Entries = [two, one] }), ct);
            var finish = Next(reordered, "finish");
            var closed = await ApplyWorkoutAsync(a, finish, ct);
            Assert.Null(closed.PausedAt);
            Assert.NotNull(closed.FinishedAt);
            Assert.Null(closed.Data.RestUntil);
            Assert.Equal(0, closed.Data.RestLeftMs);
            Assert.Equal("completed", closed.Status);
            var again = await ApplyWorkoutAsync(a, finish, ct);
            Assert.Equal(closed.Revision, again.Revision);
            var history = await LogAsync(a, ct);
            Assert.Null(history.Active);
            var logged = Assert.Single(history.History);
            Assert.Equal(two.Id, logged.Snapshots[0].EntryId);
            Assert.Equal(weighted.Ru.Name, logged.Snapshots[1].Ru);
            Assert.Equal(JsonSerializer.Serialize(work), JsonSerializer.Serialize(logged.Data.Entries[1].Sets[1]));
            Assert.False(logged.Data.Entries[1].Sets[2].Done);

            var edited = await ApplyWorkoutAsync(a, Next(logged, "revise", logged.Data with { Notes = "Правка" }), ct);
            Assert.Equal(logged.FinishedAt, edited.FinishedAt);
            Assert.Equal(logged.Revision + 1, edited.Revision);
            Assert.Equal("Правка", Assert.Single((await LogAsync(a, ct)).History).Data.Notes);
            var repeat = Start() with { RepeatedFrom = edited.Id };
            using var wrong = await SendWorkoutAsync(b, repeat, ct);
            Assert.Equal(HttpStatusCode.NotFound, wrong.StatusCode);
            using var done = await SendWorkoutAsync(a, repeat with { Data = edited.Data }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, done.StatusCode);
            var next = await ApplyWorkoutAsync(a, repeat, ct);
            Assert.NotEqual(edited.Id, next.Id);
            Assert.Equal(edited.Id, next.RepeatedFrom);
        });
}
