using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed class WorkoutTests
{
    internal static WorkoutSet ExampleSet() => new(Guid.NewGuid(), false, null, null, null, null, null, null,
        "work", "normal", "both", false, "regular", "", []);

    internal static WorkoutCommand Start() => new(Guid.NewGuid(), Guid.NewGuid(), 0, "start",
        "Asia/Irkutsk", "kg", null, new("Тренировка", "", [], null, 0));

    [Fact]
    public async Task ContractOnlyAcceptsLargeBodiesForWorkoutOperationsAndRequiresBothHeaders()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var paths = schema.RootElement.GetProperty("paths");
        var post = paths.GetProperty("/api/v1/training/operations").GetProperty("post");
        var headers = post.GetProperty("parameters").EnumerateArray().Where(param =>
            param.GetProperty("in").GetString() == "header" && param.GetProperty("required").GetBoolean())
            .Select(param => param.GetProperty("name").GetString()).ToArray();
        Assert.Contains("X-CSRF-TOKEN", headers);
        Assert.Contains("X-Expected-Actor", headers);
        Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
        var set = schema.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("WorkoutSet");
        var types = set.GetProperty("properties").GetProperty("skipped").GetProperty("type");
        Assert.Contains(types.EnumerateArray(), type => type.GetString() == "boolean");
        Assert.Contains(types.EnumerateArray(), type => type.GetString() == "null");
        Assert.DoesNotContain(set.GetProperty("required").EnumerateArray(), key => key.GetString() == "skipped");
        using var denied = await client.GetAsync("/api/v1/training", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        using var large = new StringContent(new string(' ', 512 * 1024 + 1), Encoding.UTF8, "application/json");
        using var oversized = await client.PostAsync("/api/v1/training/operations", large, ct);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, oversized.StatusCode);
        using var medium = new StringContent(new string(' ', 512 * 1024), Encoding.UTF8, "application/json");
        using var limited = await client.PostAsync("/api/v1/gyms", medium, ct);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, limited.StatusCode);
        using var allowed = await client.PostAsync("/api/v1/training/operations", medium, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, allowed.StatusCode);
    }

    [Fact]
    public async Task TrainingMigrationMatchesCurrentModel()
    {
        await using var app = new ApiFactory();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TrainingStore>();
        Assert.NotEmpty(db.Database.GetMigrations());
        Assert.False(db.Database.HasPendingModelChanges());
    }

    [Fact]
    public void WorkoutShapeValidatesNestedTotalsAndDistinctIds()
    {
        var start = Start();
        WorkoutEntry Entry() => new(Guid.NewGuid(), Guid.NewGuid(), 0, "",
            Enumerable.Range(1, 50).Select(_ => ExampleSet()).ToArray());
        var entries = Enumerable.Range(1, 6).Select(_ => Entry()).ToArray();
        var data = start.Data with { Entries = entries };
        Assert.True(WorkoutRules.ValidShape(start with { Data = data }));
        Assert.False(WorkoutRules.ValidShape(start with { Data = data with { Entries = [.. entries, Entry()] } }));
        var duplicate = entries[0] with { Id = Guid.NewGuid() };
        Assert.False(WorkoutRules.ValidShape(start with { Data = data with { Entries = [entries[0], duplicate] } }));
        Assert.False(WorkoutRules.ValidShape(start with { Data = data with { Entries = [entries[0], entries[0]] } }));
        Assert.False(WorkoutRules.ValidShape(start with { Action = "finish" }));
        Assert.False(WorkoutRules.ValidShape(start with { TimeZone = "unknown" }));
        Assert.False(WorkoutRules.ValidShape(start with { Data = data with { Notes = "note\0" } }));
        Assert.False(WorkoutRules.ValidShape(start with { Data = data with { Title = "  " } }));
        var set = ExampleSet() with { Reps = 3, Rir = 0, Rpe = 9.5m };
        bool Valid(WorkoutSet example) => WorkoutRules.ValidShape(start with
        {
            Data = data with { Entries = [entries[0] with { Sets = [example] }] }
        });
        Assert.True(Valid(set));
        Assert.False(Valid(set with { Done = true }));
        Assert.False(Valid(set with { Skipped = true }));
        Assert.True(Valid(set with { Skipped = false }));
        Assert.False(Valid(set with { Rir = 0.1m }));
        Assert.False(Valid(set with { Rpe = 0m }));
        Assert.False(Valid(set with { Rpe = 10.5m }));
        Assert.False(Valid(set with { Side = "invalid" }));
        Assert.False(Valid(set with { Notes = new string('a', 401) }));
    }

    [Fact]
    public void RegularSetsEnforceMeasurementBoundaries()
    {
        var draft = ExampleSet() with { Reps = 10 };
        Assert.True(WorkoutRules.ValidSet(draft, "total"));
        var done = draft with { Done = true };
        Assert.False(WorkoutRules.ValidSet(done, "total"));
        Assert.True(WorkoutRules.ValidSet(done, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(done with { Weight = 0 }, "bodyweight"));
        Assert.True(WorkoutRules.ValidSet(done with { Weight = 99999.999m, Reps = 9999 }, "perDumbbell"));
        Assert.False(WorkoutRules.ValidSet(done with { Weight = 100000m }, "total"));
        Assert.False(WorkoutRules.ValidSet(done with { Weight = 0.0001m }, "added"));
        Assert.False(WorkoutRules.ValidSet(done with { Weight = -1m }, "assisted"));
        Assert.False(WorkoutRules.ValidSet(done with { Reps = 0 }, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(done with { Reps = null }, "bodyweight"));
        var timed = done with { Reps = null, DurationSeconds = 86400, DistanceMeters = 0.001m };
        Assert.True(WorkoutRules.ValidSet(timed, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(timed with { DurationSeconds = 86401 }, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(timed with { DistanceMeters = 1000000m }, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(timed with { Segments = [new(null, 1, 1)] }, "bodyweight"));
    }

    [Theory]
    [InlineData("drop")]
    [InlineData("restPause")]
    [InlineData("myo")]
    public void CompoundSetsDoNotDoubleCountBasicMeasures(string structure)
    {
        var part = new WorkoutSegment(2.5m, 4, 10);
        var set = ExampleSet() with { Structure = structure, Segments = [part, part], Done = true };
        Assert.True(WorkoutRules.ValidSet(set, "total"));
        Assert.False(WorkoutRules.ValidSet(set, "bodyweight"));
        Assert.False(WorkoutRules.ValidSet(set with { Reps = 8 }, "total"));
        Assert.False(WorkoutRules.ValidSet(set with { Segments = [part] }, "total"));
        Assert.False(WorkoutRules.ValidSet(set with { Segments = [part, part with { PauseSeconds = 3601 }] }, "total"));
        Assert.False(WorkoutRules.ValidSet(set with { Segments = [part, part with { Reps = 0 }] }, "total"));
        Assert.True(WorkoutRules.ValidSet(set with { Segments = [], Done = false }, "total"));
    }

    [Fact]
    public async Task SnapshotsAndCompletionTimesSurviveSavingAndPauses()
    {
        var start = Start();
        var set = ExampleSet() with { Done = true, Reps = 8 };
        var skipped = ExampleSet() with { Reps = 10, Skipped = true };
        var entry = new WorkoutEntry(Guid.NewGuid(), Guid.NewGuid(), 1, "", [set, skipped]);
        var data = start.Data with { Entries = [entry], RestLeftMs = 30_000 };
        var snapshot = new ExerciseSnapshot(entry.Id, entry.ExerciseId, 1, "Тест", "Test",
            "bodyweight", ["chest"], [], ["none"]);
        var now = DateTimeOffset.UtcNow;
        var row = new SessionRow { TimeZone = "UTC", Unit = "kg", StartedAt = now };
        SessionChanges.Apply(row, start with { Action = "pause", Data = data }, [snapshot], null, now);
        var previous = row.ReadContent();
        Assert.Equal(30_000, previous.Data.RestLeftMs);
        var resolved = await SessionChanges.ResolveAsync(Guid.NewGuid(), data, previous, new EmptyLookup(),
            TestContext.Current.CancellationToken);
        Assert.NotNull(resolved);
        Assert.Equal("Тест", Assert.Single(resolved).Ru);
        SessionChanges.Apply(row, start with { Action = "resume", Data = data }, resolved, previous, now.AddMinutes(2));
        var resumed = row.ReadContent();
        Assert.Equal(now, resumed.CompletedSets[set.Id]);
        Assert.DoesNotContain(skipped.Id, resumed.CompletedSets.Keys);
        Assert.True(resumed.Data.Entries[0].Sets[1].Skipped);
        Assert.Equal(120_000L, row.PausedMs);
        Assert.Equal(now.AddSeconds(150), resumed.Data.RestUntil);
    }

    private sealed class EmptyLookup : IExerciseLookup
    {
        public Task<IReadOnlyDictionary<Guid, Exercise>> ForOwnerAsync(Guid ownerId,
            IReadOnlyCollection<Guid> exerciseIds, CancellationToken token)
        {
            Assert.Empty(exerciseIds);
            return Task.FromResult<IReadOnlyDictionary<Guid, Exercise>>(new Dictionary<Guid, Exercise>());
        }
    }
}
