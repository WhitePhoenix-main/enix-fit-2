using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using EnixFit.Analytics;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static string Periods(string from = "2025-01-01", string to = "2025-01-01",
        string compareFrom = "2024-12-31", string compareTo = "2024-12-31") =>
        $"/api/v1/analytics?from={from}&to={to}&compareFrom={compareFrom}&compareTo={compareTo}";

    private static async Task<AnalyticsReport> ReportAsync(LibraryOwner actor, CancellationToken ct,
        string? path = null)
    {
        using var response = await actor.Client.GetAsync(path ?? Periods(), ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var json = await response.Content.ReadAsStringAsync(ct);
        Assert.DoesNotContain("private-note", json);
        var report = JsonSerializer.Deserialize<AnalyticsReport>(json, JsonSerializerOptions.Web)!;
        Assert.Equal(actor.Id, report.UserId);
        Assert.Equal("ENIX-STATS-01", report.RuleVersion);
        return report;
    }

    [Fact]
    public async Task AnalyticsContractRequiresCurrentDatesAndPreservesNullableMeasurements()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync(Periods(), ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var get = schema.RootElement.GetProperty("paths").GetProperty("/api/v1/analytics").GetProperty("get");
        Assert.True(get.GetProperty("security")[0].TryGetProperty("Session", out _));
        var dates = get.GetProperty("parameters").EnumerateArray().ToArray();
        Assert.Equal(4, dates.Length);
        Assert.All(dates, date =>
        {
            Assert.Equal("query", date.GetProperty("in").GetString());
            Assert.Equal(date.GetProperty("name").GetString() is "from" or "to",
                date.TryGetProperty("required", out var required) && required.GetBoolean());
            Assert.Equal("date", date.GetProperty("schema").GetProperty("format").GetString());
        });
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var (type, name) in new[]
        {
            ("WorkoutData", "recovery"), ("ProgressPeriod", "recovery"), ("ActivitySession", "recovery"),
            ("StrengthPoint", "weight"), ("StrengthPoint", "estimate"), ("StrengthPoint", "recovery"),
            ("VolumeRow", "work"), ("VolumeRow", "warmup")
        })
        {
            var model = models.GetProperty(type);
            var types = model.GetProperty("properties").GetProperty(name).GetProperty("type")
                .EnumerateArray().Select(t => t.GetString()).ToArray();
            Assert.Contains("null", types);
            Assert.DoesNotContain("string", types);
            Assert.Equal(type != "WorkoutData",
                model.GetProperty("required").EnumerateArray().Any(field => field.GetString() == name));
        }
        var series = models.GetProperty("StrengthSeries");
        var requiredFields = series.GetProperty("required").EnumerateArray().Select(field => field.GetString());
        Assert.Contains("observation", requiredFields);
        Assert.DoesNotContain("recoveryObservation", requiredFields);
        var choices = series.GetProperty("properties").GetProperty("recoveryObservation").GetProperty("enum");
        Assert.Equal(new[] { "bothDeclined", "notBothDeclined", "incomplete" },
            choices.EnumerateArray().Where(value => value.ValueKind != JsonValueKind.Null).Select(value => value.GetString()));
        Assert.DoesNotContain(typeof(WorkoutCommand).Assembly.GetReferencedAssemblies(),
            reference => reference.Name == "EnixFit.Analytics");
        Assert.DoesNotContain(typeof(AnalyticsReport).Assembly.GetTypes(), type => typeof(DbContext).IsAssignableFrom(type));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task AnalyticsRejectsAmbiguousDatesAndAcceptsOverlappingLeapYearWindows() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            foreach (var path in new[]
            {
                "/api/v1/analytics", "/api/v1/analytics?from=2025-01-01&to=2025-01-01&compareFrom=2025-01-01",
                "/api/v1/analytics?from=2025-01-01&to=2025-01-01&compareTo=2025-01-01",
                Periods("2025-01-02"), Periods(compareTo: "2024-11-30"),
                Periods("2024-01-01"), Periods(compareFrom: "2023-12-31"),
                Periods("2025-02-29", "2025-03-02"), Periods("2025-1-1"), Periods("1969-12-31", "1970-01-01"),
                Periods(compareFrom: "9999-01-01", compareTo: "9999-01-01"),
                Periods() + "&from=2025-01-01", Periods() + $"&userId={b.Id}"
            })
            {
                using var bad = await a.Client.GetAsync(path, ct);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
                Assert.True(bad.Headers.CacheControl?.NoStore);
            }
            var leap = await ReportAsync(a, ct, Periods("2024-01-01", "2024-12-31", "2024-01-01", "2024-12-31"));
            Assert.Equal(leap.Current.From, leap.Previous!.From);
            Assert.Equal(0, leap.Current.Sessions);
            Assert.Empty(leap.Previous!.Workouts);
            Assert.Empty(leap.Series);
            Assert.Null(leap.Current.Recovery);
            var bounds = await ReportAsync(a, ct, Periods("1970-01-01", "1970-01-01", "9998-12-31", "9998-12-31"));
            Assert.Equal(new DateOnly(9998, 12, 31), bounds.Previous!.To);
        });

    private static WorkoutEntry AnalyticsEntry(Guid exerciseId, decimal weight) =>
        new(Guid.NewGuid(), exerciseId, 0, "private-note", [
            ExampleSet() with { Done = true, Kind = "warmup", Weight = 20, Reps = 3 },
            ExampleSet() with { Done = true, Weight = weight, Reps = 5, Rir = 0, Rpe = 9.5m, Notes = "private-note" },
            ExampleSet() with { Done = false, Weight = 300, Reps = 10 }
        ]);

    private static async Task<WorkoutSession> LogWorkoutAsync(LibraryOwner actor, Guid exerciseId, decimal weight,
        DateTimeOffset instant, CancellationToken ct, string zone = "UTC")
    {
        var opened = await ApplyWorkoutAsync(actor, Start() with { OccurredAt = instant, TimeZone = zone }, ct);
        var data = opened.Data with { Entries = [AnalyticsEntry(exerciseId, weight)], Notes = "private-note" };
        return await ApplyWorkoutAsync(actor, Next(opened, "finish", data) with
        {
            OccurredAt = instant.AddMinutes(2)
        }, ct);
    }

    private static async Task<WorkoutSession> LogComparableAsync(LibraryOwner actor, Guid exerciseId,
        DateTimeOffset instant, int reps, int recovery, CancellationToken ct)
    {
        var opened = await ApplyWorkoutAsync(actor, Start() with { OccurredAt = instant, TimeZone = "UTC" }, ct);
        var entry = AnalyticsEntry(exerciseId, 60);
        var data = opened.Data with
        {
            Entries = [entry with { Sets = [entry.Sets[0], entry.Sets[1] with { Reps = reps }] }],
            Recovery = recovery
        };
        return await ApplyWorkoutAsync(actor, Next(opened, "finish", data) with { OccurredAt = instant.AddMinutes(2) }, ct);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task E04_RecoveryFollowsTheSameThreeRevisionsAndDisappearsAfterRemovingAWorkSet() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var bench = (await a.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var start = new DateTimeOffset(2025, 1, 1, 10, 0, 0, TimeSpan.Zero);
            await LogComparableAsync(a, bench.Id, start, 9, 4, ct);
            await LogComparableAsync(a, bench.Id, start.AddHours(1), 8, 3, ct);
            await LogComparableAsync(b, bench.Id, start.AddMinutes(90), 20, 1, ct);
            var last = await LogComparableAsync(a, bench.Id, start.AddHours(2), 7, 2, ct);
            var series = Assert.Single((await ReportAsync(a, ct)).Series);
            Assert.Equal("decline", series.Observation);
            Assert.Equal("bothDeclined", series.RecoveryObservation);
            Assert.Equal(3, series.Points.Length);
            Assert.Null(Assert.Single((await ReportAsync(b, ct)).Series).RecoveryObservation);

            var changed = await ApplyWorkoutAsync(a, Next(last, "revise", last.Data with { Recovery = 3 }), ct);
            var edited = Assert.Single((await ReportAsync(a, ct)).Series);
            Assert.Equal("decline", edited.Observation);
            Assert.Equal("notBothDeclined", edited.RecoveryObservation);
            Assert.Equal(changed.Revision, edited.Points[^1].Revision);
            var cleared = await ApplyWorkoutAsync(a, Next(changed, "revise", changed.Data with { Recovery = null }), ct);
            Assert.Equal("incomplete", Assert.Single((await ReportAsync(a, ct)).Series).RecoveryObservation);

            var entry = cleared.Data.Entries[0];
            await ApplyWorkoutAsync(a, Next(cleared, "revise", cleared.Data with
            {
                Entries = [entry with { Sets = [entry.Sets[0]] }]
            }), ct);
            var remaining = Assert.Single((await ReportAsync(a, ct)).Series);
            Assert.Equal("insufficient", remaining.Observation);
            Assert.Null(remaining.RecoveryObservation);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task RecoveryIsOptionalOnlyAtFinishAndRevisionAndNeverCopiedIntoAnotherSession() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var bench = (await a.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var start = Start() with { OccurredAt = new DateTimeOffset(2025, 1, 1, 0, 0, 0, TimeSpan.Zero) };
            using var invalid = await SendWorkoutAsync(a, start with { Data = start.Data with { Recovery = 2 } }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            var opened = await ApplyWorkoutAsync(a, start, ct);
            Assert.Null(opened.Data.Recovery);
            var data = opened.Data with { Entries = [AnalyticsEntry(bench.Id, 80)], Recovery = 1 };
            foreach (var action in new[] { "save", "pause", "discard" })
            {
                using var rejected = await SendWorkoutAsync(a, Next(opened, action, data), ct);
                Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            }
            var finish = Next(opened, "finish", data);
            var json = JsonSerializer.SerializeToNode(finish, JsonSerializerOptions.Web)!;
            foreach (var value in new JsonNode[] { 0, 6, 2.5m, "3" })
            {
                json["data"]!["recovery"] = value;
                using var rejected = await SendWorkoutAsync(a, json, ct);
                Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            }
            var closed = await ApplyWorkoutAsync(a, finish, ct);
            Assert.Equal(1, closed.Data.Recovery);
            var changed = await ApplyWorkoutAsync(a, Next(closed, "revise", data with { Recovery = 5 }), ct);
            Assert.Equal(5, changed.Data.Recovery);
            var replay = await ApplyWorkoutAsync(a, finish, ct, applied: 2);
            Assert.Equal(5, replay.Data.Recovery);
            var cleared = await ApplyWorkoutAsync(a, Next(changed, "revise", data with { Recovery = null }), ct);
            Assert.Null(cleared.Data.Recovery);
            Assert.Null((await ReportAsync(a, ct)).Current.Recovery);
            var repeat = Start() with { RepeatedFrom = closed.Id };
            using var forged = await SendWorkoutAsync(a, repeat with { Data = repeat.Data with { Recovery = 1 } }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, forged.StatusCode);
            Assert.Null((await ApplyWorkoutAsync(a, repeat, ct)).Data.Recovery);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task LocalDatesSeparateAthletesAndCurrentRecordsExcludeLaterComparisonResults() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var bench = (await a.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            // Same UTC start, opposite sides of the reporting date boundary.
            var instant = new DateTimeOffset(2025, 1, 2, 3, 0, 0, TimeSpan.Zero);
            var bOnly = await LogWorkoutAsync(b, bench.Id, 250, instant, ct, "Pacific/Honolulu");
            var prior = await LogWorkoutAsync(a, bench.Id, 70, instant.AddDays(-2), ct);
            var opened = await ApplyWorkoutAsync(a, Start() with
            {
                TimeZone = "Pacific/Honolulu",
                OccurredAt = instant
            }, ct);
            var paused = await ApplyWorkoutAsync(a, Next(opened, "pause") with
            {
                OccurredAt = instant.AddMinutes(1)
            }, ct);
            var pending = await ReportAsync(a, ct);
            Assert.Empty(pending.Current.Workouts);
            Assert.Equal(prior.Id, Assert.Single(pending.Previous!.Workouts).SessionId);
            var resumed = await ApplyWorkoutAsync(a, Next(paused, "resume") with
            {
                OccurredAt = instant.AddMinutes(2)
            }, ct);
            var entry = AnalyticsEntry(bench.Id, 80);
            var data = resumed.Data with { Entries = [entry], Recovery = 4, Notes = "private-note" };
            var current = await ApplyWorkoutAsync(a, Next(resumed, "finish", data) with
            {
                OccurredAt = instant.AddMinutes(8)
            }, ct);
            var later = await LogWorkoutAsync(a, bench.Id, 100, instant, ct, "Asia/Irkutsk");
            var cancelled = await ApplyWorkoutAsync(a, Start() with { OccurredAt = instant.AddDays(-1) }, ct);
            await ApplyWorkoutAsync(a, Next(cancelled, "discard"), ct);
            var report = await ReportAsync(a, ct);
            var period = report.Current;
            Assert.Equal(1, period.Sessions);
            Assert.Equal(1, period.Days);
            Assert.Equal(420_000L, period.DurationMs);
            Assert.Equal(4m, period.Recovery);
            Assert.Equal(1, period.RecoveryCount);
            Assert.Equal(new DateOnly(2025, 1, 1), Assert.Single(period.Activity).Date);
            Assert.Equal(current.Id, Assert.Single(period.Workouts).SessionId);
            var volume = Assert.Single(period.Volumes);
            Assert.Equal(400m, volume.Work);
            Assert.Equal(60m, volume.Warmup);
            Assert.Equal(5L, volume.Reps);
            Assert.Equal(current.Id, Assert.Single(volume.SessionIds));
            Assert.All(period.Muscles, m => Assert.Equal(current.Id, Assert.Single(m.SessionIds)));
            Assert.Equal(2, period.Effort.Length);
            Assert.All(period.Effort, bin => Assert.Equal(current.Id, Assert.Single(bin.SessionIds)));
            var point = Assert.Single(Assert.Single(report.Series).Points);
            Assert.Equal(current.Revision, point.Revision);
            Assert.Equal(entry.Sets[1].Id, point.SetId);
            Assert.Equal(90m, point.Estimate);
            var windows = await ReportAsync(a, ct, Periods(compareFrom: "2025-01-02", compareTo: "2025-01-02"));
            Assert.Equal(later.Id, Assert.Single(windows.Previous!.Workouts).SessionId);
            var records = Assert.Single(windows.Series).Records;
            Assert.Equal(current.Id, Assert.Single(records, r => r.Metric == "weight").Source.SessionId);
            Assert.DoesNotContain(records, r => r.Source.SessionId == later.Id || r.Source.SessionId == bOnly.Id);
            var overlap = await ReportAsync(a, ct, Periods(compareFrom: "2025-01-01", compareTo: "2025-01-01"));
            Assert.Equal(1, overlap.Current.Sessions);
            Assert.Equal(1, overlap.Previous!.Sessions);
            Assert.Equal(current.Id, Assert.Single(Assert.Single(overlap.Series).Previous).SessionId);
            var other = await ReportAsync(b, ct);
            Assert.Equal(bOnly.Id, Assert.Single(other.Current.Workouts).SessionId);
            Assert.Equal(250m, Assert.Single(Assert.Single(other.Series).Points).Weight);
            Assert.Empty(other.Previous!.Activity);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task AnOldRecordOutsideTheFiftySessionLogCanBeCorrectedAndDeletedWithoutReplayResurrection() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var bench = (await a.ReadAsync(ct)).Exercises.Single(e => e.Media == "bench");
            var start = new DateTimeOffset(2020, 1, 1, 8, 0, 0, TimeSpan.Zero);
            var old = await LogWorkoutAsync(a, bench.Id, 100, start, ct);
            for (var i = 1; i <= 50; i++)
                await LogWorkoutAsync(a, bench.Id, 20, start.AddDays(i), ct);
            var now = await LogWorkoutAsync(a, bench.Id, 80, start.AddYears(5), ct);
            Assert.DoesNotContain((await LogAsync(a, ct)).History, row => row.Id == old.Id);
            static StrengthPoint Best(AnalyticsReport report) =>
                Assert.Single(Assert.Single(report.Series).Records, row => row.Metric == "weight").Source;
            var first = Best(await ReportAsync(a, ct));
            Assert.Equal(old.Id, first.SessionId);
            Assert.Equal(old.Revision, first.Revision);
            Assert.Equal(100m, first.Weight);
            var oldEntry = old.Data.Entries[0];
            var warmup = oldEntry.Sets[0];
            var changedSet = oldEntry.Sets[1] with { Weight = 90 };
            var changedEntry = oldEntry with { Sets = [warmup, changedSet] };
            var correction = Next(old, "revise", old.Data with { Entries = [changedEntry] });
            var updated = await ApplyWorkoutAsync(a, correction, ct);
            var changed = Best(await ReportAsync(a, ct));
            Assert.Equal(updated.Revision, changed.Revision);
            Assert.Equal(90m, changed.Weight);
            Assert.Equal(changedSet.Id, changed.SetId);
            var removed = await ApplyWorkoutAsync(a, Next(updated, "revise", updated.Data with
            {
                Entries = [oldEntry with { Sets = [warmup] }]
            }), ct);
            var replay = await ApplyWorkoutAsync(a, correction, ct, applied: updated.Revision);
            Assert.Equal(removed.Revision, replay.Revision);
            var final = await ReportAsync(a, ct);
            Assert.Equal(now.Id, Best(final).SessionId);
            Assert.DoesNotContain(Assert.Single(final.Series).Records, r => r.Source.SetId == changedSet.Id);
            var historical = await ReportAsync(a, ct, Periods("2020-01-01", "2020-01-01"));
            Assert.Empty(historical.Series);
            Assert.Equal(0, historical.Current.WorkSets);
            Assert.Null(Assert.Single(historical.Current.Volumes).Work);
        });
}
