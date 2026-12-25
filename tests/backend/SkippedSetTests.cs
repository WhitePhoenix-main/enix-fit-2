using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Training;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R02_ExplicitSkipSurvivesDraftAndCompletion() => WithOwnersAsync(async (a, b, ct) =>
    {
        var (program, _) = await EngineSetupAsync(a, ct);
        var started = await ApplyWorkoutAsync(a, Launch(program), ct);
        var save = Next(started, "save");
        var body = JsonSerializer.SerializeToNode(save, JsonSerializerOptions.Web)!;
        var row = body["data"]!["entries"]![0]!["sets"]![2]!;
        row["skipped"] = true;
        row["notes"] = "No time";
        using var response = await SendWorkoutAsync(a, body, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = (await response.Content.ReadFromJsonAsync<WorkoutSession>(ct))!;
        Assert.Equal(2, saved.Revision);
        var active = (await LogAsync(a, ct)).Active!;
        Assert.True(active.Data.Entries[0].Sets[2].Skipped);
        using var foreign = await GetWorkoutAsync(b, saved.Id, ct);
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        Assert.DoesNotContain("No time", await foreign.Content.ReadAsStringAsync(ct));

        var retry = body.Deserialize<WorkoutCommand>(JsonSerializerOptions.Web)!;
        row["skipped"] = false;
        using var changed = await SendWorkoutAsync(a, body, ct);
        Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
        Assert.Contains("operation_reused", await changed.Content.ReadAsStringAsync(ct));
        using var stale = await SendWorkoutAsync(a, Next(started, "save"), ct);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Contains("stale_revision", await stale.Content.ReadAsStringAsync(ct));
        using var noWork = await SendWorkoutAsync(a, Next(active, "finish"), ct);
        Assert.Equal(HttpStatusCode.BadRequest, noWork.StatusCode);

        var paused = await ApplyWorkoutAsync(a, Next(active, "pause"), ct);
        var resumed = await ApplyWorkoutAsync(a, Next(paused, "resume"), ct);
        var sets = resumed.Data.Entries[0].Sets;
        Assert.True(sets[2].Skipped);
        sets[1] = sets[1] with { Done = true };
        sets[2] = sets[2] with { Done = true };
        using var contradictory = await SendWorkoutAsync(a, Next(resumed, "finish"), ct);
        Assert.Equal(HttpStatusCode.BadRequest, contradictory.StatusCode);
        sets[2] = sets[2] with { Done = false };
        var closed = await ApplyWorkoutAsync(a, Next(resumed, "finish"), ct);
        var completed = Assert.Single((await LogAsync(a, ct)).History);
        var rows = completed.Data.Entries[0].Sets;
        Assert.False(rows[0].Done);
        Assert.Null(rows[0].Skipped);
        Assert.True(rows[1].Done);
        Assert.False(rows[2].Done);
        Assert.True(rows[2].Skipped);
        Assert.Equal("No time", rows[2].Notes);
        Assert.Equal(started.Data.Entries[0].Sets[2].Weight, rows[2].Weight);
        Assert.Equal(started.Data.Entries[0].Sets[2].Reps, rows[2].Reps);
        rows[2] = rows[2] with { Skipped = null, Done = true };
        var corrected = await ApplyWorkoutAsync(a, Next(completed, "revise"), ct);
        var replay = await ApplyWorkoutAsync(a, retry, ct, applied: saved.Revision);
        Assert.Equal(corrected.Revision, replay.Revision);
        Assert.Equal(closed.FinishedAt, replay.FinishedAt);
        Assert.True(replay.Data.Entries[0].Sets[2].Done);
        Assert.Null(replay.Data.Entries[0].Sets[2].Skipped);
        Assert.Equal(JsonSerializer.Serialize(started.Plan), JsonSerializer.Serialize(replay.Plan));
        Assert.Equal(JsonSerializer.Serialize(started.Snapshots), JsonSerializer.Serialize(replay.Snapshots));
    });
}
