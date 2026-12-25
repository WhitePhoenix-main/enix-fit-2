using System.Text.Json;
using EnixFit.Analytics;
using EnixFit.Programs;
using EnixFit.Training;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed class AnalyticsRuleTests
{
    private static readonly DateOnly Day = new(2028, 2, 28);
    private static readonly Guid Bench = new("00000004-0000-4000-8000-000000000005");
    private static Guid Id(int n) => new(n, 0, 0, new byte[8]);
    private static WorkoutSet Set(int id, int reps = 8, decimal? weight = 50) =>
        new(Id(id), true, weight, reps, null, null, null, null, "work", "normal", "both", false, "regular", "", []);

    private static WorkoutSession Session(int day, params WorkoutSet[] sets)
    {
        var start = new DateTimeOffset(Day.AddDays(day).ToDateTime(new TimeOnly(12, 0)), TimeSpan.Zero);
        var entry = new WorkoutEntry(Id(10), Bench, 0, "private entry", sets.Length == 0 ? [Set(1)] : sets);
        var snapshot = new ExerciseSnapshot(entry.Id, Bench, 1, "Жим", "Bench", "total",
            ["chest"], ["triceps"], ["barbell", "bench"]);
        return new(Id(day + 1000), 4, "completed", start, start.AddMinutes(20), null, 30000, "UTC", "kg", null,
            new("Workout", "private note", [entry], null, 0), [snapshot]);
    }

    private static AnalyticsReport Window(DateOnly from, DateOnly to, DateOnly compareFrom, DateOnly compareTo,
        params WorkoutSession[] sessions)
    {
        var calculator = new AnalyticsCalculator(Id(500), from, to, compareFrom, compareTo);
        foreach (var session in sessions.OrderBy(s => s.StartedAt).ThenBy(s => s.Id)) calculator.Add(session);
        return calculator.Finish();
    }

    private static AnalyticsReport Report(params WorkoutSession[] sessions) =>
        Window(Day, Day.AddDays(6), Day.AddDays(-7), Day.AddDays(-1), sessions);

    [Fact]
    public void R05_ThreeSessionsInSevenDaysIncludeBothEndsAndCountDistinctDaysSeparately()
    {
        var first = Session(0, Set(1) with { Kind = "warmup" }, Set(2, 8), Set(3, 7)) with { PausedMs = 60_000 };
        var later = Session(0, Set(1, 8, 0), Set(2, 10, 100) with { Done = false, Skipped = true }) with
        {
            Id = Id(1010), StartedAt = first.StartedAt.AddHours(6), FinishedAt = first.FinishedAt!.Value.AddHours(6),
            PausedMs = 0
        };
        var last = Session(6, Set(1, 8), Set(2, 8, 52.125m) with { Rir = 0 }) with { Revision = 8, PausedMs = 60_000 };
        var calculator = new AnalyticsCalculator(Id(500), Day, Day.AddDays(6), null, null);
        foreach (var workout in new[] { Session(-1), first, later, Session(2) with { Status = "paused" },
            last, Session(7, Set(1, 8, 100)) }) calculator.Add(workout);
        var report = calculator.Finish();
        var period = report.Current;
        Assert.Equal(7, period.To.DayNumber - period.From.DayNumber + 1);
        Assert.Equal((3, 2, 58 * 60_000L, 5, 1),
            (period.Sessions, period.Days, period.DurationMs, period.WorkSets, period.WarmupSets));
        Assert.Equal(new[] { 2, 1 }, period.Activity.Select(day => day.Sessions));
        Assert.Equal(1567m, Assert.Single(period.Volumes).Work);
        Assert.Null(period.Recovery);
        var series = Assert.Single(report.Series);
        Assert.Equal("disabled", series.Observation);
        Assert.Null(series.RecoveryObservation);
        Assert.Equal(new[] { 50m, 50m, 0m, 50m, 52.125m }, series.Points.Select(p => p.Weight!.Value));
        var best = Assert.Single(series.Records, record => record.Metric == "weight").Source;
        Assert.Equal((last.Id, last.Revision, last.Data.Entries[0].Id, last.Data.Entries[0].Sets[1].Id),
            (best.SessionId, best.Revision, best.EntryId, best.SetId));
        Assert.Equal(series.Points[^1], best);
        Assert.Equal(later.Id, Assert.Single(series.Records, r => r.Metric == "reps" && r.Source.Weight == 0).Source.SessionId);
    }

    [Fact]
    public void R05_PlannedSetReplacedDuringRevisionCannotSupportAnApparentJointDecline()
    {
        WorkoutSession Planned(int day, int reps, int rating)
        {
            var item = new PlanItem(Id(10), Bench, null, "double", 0, 90,
                [new(Id(1), "work", 50, 6, 10, 2, null), new(Id(2), "work", 50, 6, 10, 2, null)]);
            var plan = new PlanSnapshot(new(Id(90), 1, Id(120 + day)), "Plan", "Block", day,
                new(Id(95), "Day", 1, [item]), false, 0);
            return Rated(day, reps, rating) with { Plan = plan };
        }
        var first = Planned(1, 9, 4);
        var second = Planned(2, 8, 3);
        var third = Planned(3, 7, 2);
        Assert.Equal("bothDeclined", Assert.Single(Report(first, second, third).Series).RecoveryObservation);
        var entry = third.Data.Entries[0];
        var replacement = entry.Sets[1] with { Id = Id(33) };
        var revised = third with
        {
            Revision = third.Revision + 1,
            Data = third.Data with { Entries = [entry with { Sets = [entry.Sets[0], replacement] }] }
        };
        var result = Report(first, second, revised);
        var series = Assert.Single(result.Series);
        Assert.Equal(6, result.Current.WorkSets);
        Assert.Equal(replacement.Id, series.Points[^1].SetId);
        Assert.Equal(revised.Revision, series.Points[^1].Revision);
        Assert.Equal("changed", series.Observation);
        Assert.Null(series.RecoveryObservation);

        foreach (var workout in new[] { first, second, third })
        {
            var sets = workout.Data.Entries[0].Sets;
            sets[0] = sets[0] with { Side = "left" };
            sets[1] = sets[1] with { Side = "right" };
        }
        Assert.Equal("bothDeclined",
            Assert.Single(Report(first, second, third).Series, row => row.Side == "left").RecoveryObservation);
        var swapped = third.Data.Entries[0].Sets;
        swapped[0] = swapped[0] with { Side = "right" };
        swapped[1] = swapped[1] with { Side = "left" };
        Assert.All(Report(first, second, third).Series, row =>
        {
            Assert.Equal("changed", row.Observation);
            Assert.Null(row.RecoveryObservation);
        });
    }

    [Fact]
    public void ImportedActivityWithoutAnEndTimeDoesNotInventTrainingTime()
    {
        var measuredZero = Session(0);
        var report = Report(measuredZero with { FinishedAt = measuredZero.StartedAt, PausedMs = 0 },
            Session(1), Session(2) with { ImportSource = "fitnotes" },
            Session(3) with { ImportSource = "liftosaur" });
        var current = report.Current;
        Assert.Equal(4, current.Sessions);
        Assert.Equal(4, current.WorkSets);
        Assert.Equal(1170000, current.DurationMs);
        Assert.Equal(0, current.Workouts[0].DurationMs);
        Assert.False(current.Workouts[0].DurationUnknown);
        Assert.False(current.Workouts[1].DurationUnknown);
        Assert.All(current.Workouts.Skip(2), workout =>
        {
            Assert.True(workout.DurationUnknown);
            Assert.Equal(0, workout.DurationMs);
        });
    }

    [Fact]
    public void EmptyWindowsHaveNoInventedPointsScoresOrRecords()
    {
        var report = Report(Session(-8), Session(7), Session(1) with { Status = "active", FinishedAt = null },
            Session(2) with { Status = "discarded" });
        Assert.Equal("ENIX-STATS-02", report.RuleVersion);
        Assert.Equal(Id(500), report.UserId);
        Assert.Empty(report.Series);
        foreach (var period in new[] { report.Current, report.Previous! })
        {
            Assert.Equal(0, period.Sessions);
            Assert.Equal(0, period.Days);
            Assert.Equal(0, period.DurationMs);
            Assert.Null(period.Recovery);
            Assert.Equal(0, period.RecoveryCount);
            Assert.Empty(period.Activity);
            Assert.Empty(period.Workouts);
            Assert.Empty(period.Volumes);
            Assert.Empty(period.Effort);
            Assert.Empty(period.Muscles);
        }
    }

    [Fact]
    public void BothWindowsAreInclusiveAndAnOverlapCountsOnceInEach()
    {
        var middle = Session(1);
        var second = middle with { Id = Id(1010), PausedMs = 1800000 };
        var report = Window(Day, Day.AddDays(1), Day.AddDays(1), Day.AddDays(2),
            Session(-1), Session(0), middle, second, Session(2), Session(3));
        Assert.Equal(3, report.Current.Sessions);
        Assert.Equal(3, report.Previous!.Sessions);
        Assert.Equal(2, report.Current.Days);
        Assert.Equal(new ActivityDay(Day.AddDays(1), 2, 1170000, 2, 0), report.Current.Activity[1]);
        Assert.Equal(report.Current.Activity[1], report.Previous!.Activity[0]);
        Assert.Equal(2340000, report.Current.DurationMs);
        Assert.Equal(0, report.Current.Workouts[^1].DurationMs);
        Assert.Equal(1200m, Assert.Single(report.Current.Volumes).Work);
        var series = Assert.Single(report.Series);
        Assert.Equal(new[] { Id(1000), Id(1001), Id(1010) }, series.Points.Select(p => p.SessionId));
        Assert.Equal(new[] { Id(1001), Id(1010), Id(1002) }, series.Previous.Select(p => p.SessionId));
    }

    [Fact]
    public void SessionZoneAtStartControlsTheDayAndTheRecordCutoffEvenAcrossUtcMidnight()
    {
        var east = Session(0, Set(1, 10, 80));
        var west = Session(1, Set(1, 6, 40));
        var evening = new DateTimeOffset(2028, 2, 28, 16, 0, 0, TimeSpan.Zero);
        var morning = evening.AddHours(12);
        var report = Window(Day, Day, Day.AddDays(1), Day.AddDays(1),
            east with { TimeZone = "Asia/Irkutsk", StartedAt = evening, FinishedAt = evening.AddHours(1) },
            west with { TimeZone = "America/New_York", StartedAt = morning, FinishedAt = morning.AddHours(2) });
        Assert.Equal(west.Id, Assert.Single(report.Current.Workouts).SessionId);
        Assert.Equal(east.Id, Assert.Single(report.Previous!.Workouts).SessionId);
        Assert.Equal(new DateOnly(2028, 2, 29), Assert.Single(report.Previous!.Activity).Date);
        Assert.Equal(7170000, report.Current.DurationMs);
        var series = Assert.Single(report.Series);
        Assert.All(series.Records, record => Assert.Equal(west.Id, record.Source.SessionId));
        Assert.Equal(40m, Assert.Single(series.Records, r => r.Metric == "weight").Source.Weight);
    }

    [Fact]
    public void HistoricalRecordsUseAllEarlierDaysAndKeepTheFirstSourceForTies()
    {
        var oldest = Session(-75, Set(1, 9, 70) with { Rir = 0 }, Set(2, 9, 70) with { Rir = 0 });
        var intervening = Enumerable.Range(1, 60).Select(n => Session(-75 + n, Set(1, 9, 70)));
        var current = Session(0, Set(1, 8, 50.125m), Set(2, 9, 50.126m), Set(3, 10, 50.125m));
        var report = Report([oldest, .. intervening, current]);
        var series = Assert.Single(report.Series);
        Assert.Equal(3, series.Points.Length);
        Assert.Empty(series.Previous);
        var best = Assert.Single(series.Records, r => r.Metric == "weight").Source;
        Assert.Equal(oldest.Id, best.SessionId);
        Assert.Equal(Id(1), best.SetId);
        Assert.Equal(90m, Assert.Single(series.Records, r => r.Metric == "estimate").Source.Estimate);
        Assert.Equal(new[] { Id(3), Id(2), Id(1) },
            series.Records.Where(r => r.Metric == "reps").Select(r => r.Source.SetId));
        var laterOnly = Window(Day, Day, Day.AddDays(1), Day.AddDays(1), Session(1));
        Assert.Empty(Assert.Single(laterOnly.Series).Records);
    }

    [Fact]
    public void RevisingThenRemovingASetReplacesTheOldVolumeAndRecordsFromCurrentRevisions()
    {
        var initial = Session(0, Set(1), Set(2, 7) with { Rir = 0 });
        var first = Report(initial);
        Assert.Equal(750m, Assert.Single(first.Current.Volumes).Work);
        var revised = Session(0, Set(1), Set(2) with { Rir = 0 }) with { Revision = 5 };
        var second = Report(revised);
        Assert.Equal(800m, Assert.Single(second.Current.Volumes).Work);
        var estimate = Assert.Single(Assert.Single(second.Series).Records, r => r.Metric == "estimate").Source;
        Assert.Equal(62.1m, estimate.Estimate);
        Assert.Equal(5, estimate.Revision);
        Assert.Equal(Id(10), estimate.EntryId);
        Assert.Equal(Id(2), estimate.SetId);
        var afterRemoval = Report(Session(0, Set(1)) with { Revision = 6 });
        Assert.Equal(400m, Assert.Single(afterRemoval.Current.Volumes).Work);
        Assert.Equal(6, Assert.Single(afterRemoval.Current.Workouts).Revision);
        Assert.DoesNotContain(Assert.Single(afterRemoval.Series).Records, r => r.Metric == "estimate");
        Assert.Equal(750m, Assert.Single(first.Current.Volumes).Work);
    }

    [Theory]
    [InlineData("drop")]
    [InlineData("restPause")]
    [InlineData("myo")]
    public void SegmentsCountOnceAndWarmupAndDraftsCannotInflateWorkOrEffort(string structure)
    {
        var compound = Set(3) with
        {
            Structure = structure,
            Reps = null,
            Weight = null,
            Segments = [new(50, 5, 0), new(40, 5, 20)],
            Rir = 1.5m,
            Rpe = 8
        };
        var session = Session(0, Set(1, 10, 20) with { Kind = "warmup", Rir = 0 }, Set(2), compound,
            Set(4, 99, 99) with { Done = false, Rpe = 10 },
            Set(5, 8, 120) with { Done = false, Skipped = true, Rir = 0 });
        var report = Report(session);
        var row = Assert.Single(report.Current.Volumes);
        Assert.Equal(850m, row.Work);
        Assert.Equal(200m, row.Warmup);
        Assert.Equal(18, row.Reps);
        Assert.Equal(2, row.WorkSets);
        Assert.Equal(1, row.WarmupSets);
        Assert.Equal(0, row.DurationSeconds);
        Assert.Equal(session.Id, Assert.Single(row.SessionIds));
        Assert.Equal(new[] { "rir", "rpe" }, report.Current.Effort.Select(b => b.Scale));
        Assert.Equal(new decimal[] { 1.5m, 8 }, report.Current.Effort.Select(b => b.Value));
        Assert.Equal(Id(2), Assert.Single(Assert.Single(report.Series).Points).SetId);
    }

    [Fact]
    public void DirectAndIndirectContributionsAndEffortBinsExposeUniqueSessions()
    {
        var session = Session(0, Set(1) with { Rir = 0 }, Set(2) with { Rir = 0, Rpe = 8 });
        var entry = new WorkoutEntry(Id(20), Id(777), 0, "", [Set(3) with { Rir = 0 }]);
        var first = session.Snapshots[0] with { Primary = ["chest", "chest"], Secondary = ["chest", "triceps"] };
        var other = first with
        {
            ExerciseId = entry.ExerciseId,
            EntryId = entry.Id,
            Primary = ["triceps"],
            Secondary = ["chest", "chest"]
        };
        var combined = session with
        {
            Data = session.Data with { Entries = [.. session.Data.Entries, entry] },
            Snapshots = [other, first]
        };
        var next = Session(1, Set(1) with { Rir = 0 });
        var period = Report(combined, next).Current;
        var chest = Assert.Single(period.Muscles, m => m.Muscle == "chest");
        var triceps = Assert.Single(period.Muscles, m => m.Muscle == "triceps");
        Assert.Equal((3, 1, 2), (chest.Direct, chest.Indirect, chest.Sessions));
        Assert.Equal((1, 3, 2), (triceps.Direct, triceps.Indirect, triceps.Sessions));
        Assert.Equal(new[] { combined.Id, next.Id }, chest.SessionIds);
        Assert.Equal(chest.SessionIds, Assert.Single(period.Volumes).SessionIds);
        var rir = Assert.Single(period.Effort, b => b.Scale == "rir");
        Assert.Equal(4, rir.Count);
        Assert.Equal(chest.SessionIds, rir.SessionIds);
        Assert.Equal(combined.Id, Assert.Single(Assert.Single(period.Effort, b => b.Scale == "rpe").SessionIds));
    }

    [Fact]
    public void TimeDistanceAndAdvancedWorkRemainInActivityButAreNotStrengthPoints()
    {
        var report = Report(Session(0, Set(1) with { Reps = null, DurationSeconds = 30, DistanceMeters = 55.125m },
            Set(2) with { Amrap = true }, Set(3) with { Role = "top" }, Set(4) with { Role = "backoff" },
            Set(5) with { DurationSeconds = 10 }, Set(6) with { DistanceMeters = 1.25m }));
        Assert.Empty(report.Series);
        var volume = Assert.Single(report.Current.Volumes);
        Assert.Equal(6, volume.WorkSets);
        Assert.Equal(40, volume.DurationSeconds);
        Assert.Equal(56.375m, volume.DistanceMeters);
        Assert.Equal(40, volume.Reps);
        Assert.Equal(2000m, volume.Work);
        Assert.Null(volume.Warmup);
        var timed = Report(Session(0, Set(1) with { Reps = null, DurationSeconds = 30 }));
        Assert.Null(Assert.Single(timed.Current.Volumes).Work);
    }

    [Fact]
    public void LoadAndUnitAreIndependentWithoutDoublingOrInventingBodyweight()
    {
        WorkoutSession Load(int day, string load, string unit, decimal? weight)
        {
            var sample = Session(day, Set(1, 5, weight));
            return sample with { Unit = unit, Snapshots = [sample.Snapshots[0] with { Load = load }] };
        }
        var report = Report(Load(0, "perDumbbell", "kg", 12), Load(1, "perDumbbell", "lb", 12),
            Load(2, "bodyweight", "lb", null), Load(3, "assisted", "lb", 20),
            Load(4, "added", "lb", 20), Load(5, "bodyweight", "kg", null), Load(6, "total", "kg", 0));
        var volumes = report.Current.Volumes;
        Assert.Equal(6, volumes.Length);
        Assert.Equal(7, report.Series.Length);
        Assert.All(volumes.Where(v => v.Load == "perDumbbell"), row => Assert.Equal(60m, row.Work));
        var body = Assert.Single(volumes, v => v.Load == "bodyweight");
        Assert.Equal("none", body.Unit);
        Assert.Equal(10, body.Reps);
        Assert.Null(body.Work);
        Assert.Null(Assert.Single(volumes, v => v.Load == "assisted").Work);
        Assert.Equal(100m, Assert.Single(volumes, v => v.Load == "added").Work);
        Assert.Equal(0m, Assert.Single(volumes, v => v.Load == "total").Work);
        foreach (var series in report.Series.Where(s => s.Load is "bodyweight" or "assisted"))
            Assert.Equal("reps", Assert.Single(series.Records).Metric);
    }

    [Fact]
    public void VersionsEquipmentAndSidesRemainDistinctButEquipmentOrderIsIrrelevant()
    {
        var sample = Session(0);
        var item = sample.Snapshots[0];
        var same = Session(1) with { Snapshots = [item with { Equipment = ["bench", "barbell"] }] };
        var other = Session(2) with { Snapshots = [item with { Equipment = ["machine"] }] };
        var version = Session(3) with { Snapshots = [item with { Version = 2 }] };
        var sides = Session(4, Set(1) with { Side = "left", Rir = 0 }, Set(2) with { Side = "right", Rir = 0 });
        var report = Report(sample, same, other, version, sides);
        Assert.Equal(5, report.Series.Length);
        var pair = Assert.Single(report.Series, s => s.Points.Length == 2);
        Assert.Equal(new[] { sample.Id, same.Id }, pair.Points.Select(p => p.SessionId));
        Assert.All(report.Series.Where(s => s.Side != "both"), s => Assert.Null(Assert.Single(s.Points).Estimate));
        var json = JsonSerializer.Serialize(report);
        Assert.DoesNotContain("private", json);
        Assert.Equal(json, JsonSerializer.Serialize(Report(sides, version, other, same, sample)));
    }

    [Theory]
    [InlineData(9, 8, 7, "decline")]
    [InlineData(8, 8, 8, "steady")]
    [InlineData(9, 9, 7, "varied")]
    [InlineData(7, 8, 9, "varied")]
    public void OnlyTheLatestThreeCurrentSessionsInformTheObservation(int a, int b, int c, string expected)
    {
        var first = Session(1, Set(1, a), Set(2));
        var last = Session(3, Set(1, c), Set(2));
        var report = Report(Session(-1), Session(0, Set(1, 20, 90)),
            first with { Data = first.Data with { Recovery = 2 } }, Session(2, Set(1, b), Set(2)),
            last with { Data = last.Data with { Recovery = 5 } });
        Assert.Equal(expected, Assert.Single(report.Series).Observation);
        Assert.Equal("incomplete", report.Series[0].RecoveryObservation);
        Assert.Equal(3.5m, report.Current.Recovery);
        Assert.Equal(2, report.Current.RecoveryCount);
        Assert.Null(report.Previous!.Recovery);
        Assert.Equal(5, report.Series[0].Points[^1].Recovery);
        Assert.Equal("insufficient", Assert.Single(Report(Session(-1), first, last).Series).Observation);
    }

    private static WorkoutSession Rated(int day, int reps, int? recovery)
    {
        var session = Session(day, Set(1, reps), Set(2, 6));
        return session with { Data = session.Data with { Recovery = recovery } };
    }

    [Theory]
    [InlineData(9, 8, 7, 5, 3, 1, "decline", "bothDeclined")]
    [InlineData(9, 8, 7, 4, 4, 2, "decline", "notBothDeclined")]
    [InlineData(9, 8, 7, 5, 2, 3, "decline", "notBothDeclined")]
    [InlineData(9, 8, 7, 4, 3, 3, "decline", "notBothDeclined")]
    [InlineData(9, 9, 7, 4, 3, 2, "varied", "notBothDeclined")]
    [InlineData(9, 8, 8, 4, 3, 2, "varied", "notBothDeclined")]
    [InlineData(8, 8, 8, 4, 3, 2, "steady", "notBothDeclined")]
    [InlineData(9, 8, 7, null, 3, 2, "decline", "incomplete")]
    [InlineData(9, 8, 7, 4, null, 2, "decline", "incomplete")]
    [InlineData(9, 8, 7, 4, 3, null, "decline", "incomplete")]
    public void E04_OnlyTwoStrictConsecutiveDropsOfBothMeasuresAreAJointDecline(
        int a, int b, int c, int? ra, int? rb, int? rc, string reps, string recovery)
    {
        var sessions = new[] { Rated(0, 10, 5), Rated(1, a, ra), Rated(2, b, rb), Rated(3, c, rc), Rated(4, 6, 1) };
        var report = Window(Day, Day.AddDays(3), Day, Day.AddDays(4), sessions);
        var row = Assert.Single(report.Series);
        Assert.Equal(reps, row.Observation);
        Assert.Equal(recovery, row.RecoveryObservation);
        Assert.Equal(8, row.Points.Length);
        Assert.Equal(10, row.Previous.Length);
        Assert.Equal(1 + new[] { ra, rb, rc }.Count(r => r.HasValue), report.Current.RecoveryCount);
    }

    [Fact]
    public void E04_EquipmentChangesStartAnotherSeriesAndAnIneligibleLastSessionIsNotReplaced()
    {
        var first = Rated(0, 10, 5);
        var second = Rated(1, 9, 4);
        var third = Rated(2, 8, 3);
        var changed = third with { Snapshots = [third.Snapshots[0] with { Equipment = ["dumbbell"] }] };
        var separate = Report(first, second, changed);
        Assert.Equal(2, separate.Series.Length);
        Assert.All(separate.Series, row => Assert.Null(row.RecoveryObservation));

        var fourth = Session(3, Set(1) with { Role = "top" });
        var interrupted = Assert.Single(Report(first, second, third, fourth).Series);
        Assert.Equal(6, interrupted.Points.Length);
        Assert.Equal("changed", interrupted.Observation);
        Assert.Null(interrupted.RecoveryObservation);
        var unmarked = Session(3, Set(1) with { Done = false });
        Assert.Equal("bothDeclined", Assert.Single(Report(first, second, third, unmarked).Series).RecoveryObservation);
    }

    [Fact]
    public void IncompleteMixedAndChangedSchemesCannotBeReportedAsADecline()
    {
        var first = Session(0, Set(1, 10), Set(2));
        var second = Session(1, Set(1, 9), Set(2));
        WorkoutSession[] changes =
        [
            Session(2, Set(1), Set(2, weight: 55)),
            Session(2, Set(1, weight: 55), Set(2, weight: 55)),
            Session(2, Set(1)),
            Session(2, Set(1), Set(2) with { Done = false }),
            Session(2, Set(1), Set(2) with { Amrap = true }),
            Session(2, Set(1) with { Role = "top" })
        ];
        foreach (var changed in changes)
        {
            var row = Assert.Single(Report(first, second, changed).Series);
            Assert.Equal("changed", row.Observation);
            Assert.Null(row.RecoveryObservation);
        }
    }

    [Fact]
    public void RepeatedPlanDaysMatchOnlyWhenGoalsAndAdjustmentsRemainComparable()
    {
        WorkoutSession Planned(int week, bool deload = false, int version = 1, decimal weight = 50, bool accepted = false)
        {
            var item = new PlanItem(Id(10), Bench, null, "double", 0, 90, [new(Id(1), "work", weight, 6, 10, 2, null)]);
            var plan = new PlanSnapshot(new(Id(90), version, Id(120 + week)), "Plan", "Block", week,
                new(Id(95), "Day", 1, [item]), deload, 0, null,
                accepted ? [new(Id(140 + week), item.Id, "ENIX-PROG-01", 50, [8])] : null);
            return Session(week, Set(1, 11 - week)) with { Plan = plan };
        }
        string Compare(WorkoutSession third) => Assert.Single(Report(Planned(1), Planned(2), third).Series).Observation;
        Assert.Equal("decline", Compare(Planned(3)));
        Assert.Equal("changed", Compare(Planned(3, deload: true)));
        Assert.Equal("changed", Compare(Planned(3, version: 2)));
        Assert.Equal("changed", Compare(Planned(3, weight: 55)));
        Assert.Equal("changed", Compare(Planned(3, accepted: true)));
        Assert.Equal("changed", Compare(Session(3)));
    }
}
