using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed class EngineRuleTests
{
    private static Guid Id(int value) => new(value, 0, 0, new byte[8]);
    private static readonly Guid Bench = new("00000004-0000-4000-8000-000000000005");

    // The second working set varies. The deliberately unfinished warm-up is never evidence.
    private static EngineInput Sample(int older = 8, int latest = 8, decimal? rir = null, decimal? rpe = null)
    {
        var text = new ExerciseText("Bench", [], []);
        var exercise = new Exercise(Bench, 1, text, text, [], [], ["barbell", "bench"], "horizontalPush",
            "total", [], "bench", "", false);
        var goal = new PlanGoal(Id(10), "work", 50, 6, 8, rir, rpe);
        var item = new PlanItem(Id(20), Bench, null, "double", 0, 90,
            [goal with { Id = Id(9), Kind = "warmup", Weight = 20 }, goal, goal with { Id = Id(11) }]);
        PlanSnapshot Plan(int week) => new(new(Id(50), 2, Id(100 + week)), "Plan", "Block", week,
            new(Id(30), "Day", 1, [item with { Sets = [.. item.Sets] }]), false, 0);

        WorkoutSession Session(int week, int last)
        {
            var finished = DateTimeOffset.UnixEpoch.AddDays(week * 7);
            var work = new WorkoutSet(Id(10), true, 50, 8, null, null, rir, rpe, "work", "normal", "both",
                false, "regular", "", []);
            var entry = new WorkoutEntry(item.Id, Bench, 0, "",
                [work with { Id = Id(9), Done = false, Weight = 20, Kind = "warmup" },
                    work, work with { Id = Id(11), Reps = last }]);
            var snapshot = new ExerciseSnapshot(item.Id, Bench, 1, "Жим", "Bench", "total",
                [], [], ["bench", "barbell"]);
            return new(Id(week), 3, "completed", finished.AddMinutes(-20), finished, null, 0, "UTC", "kg",
                null, new("Day", "", [entry], null, 0), [snapshot], Plan(week));
        }

        var gym = new Gym(Id(80), "Gym", [new("bench", "kg", []), new("barbell", "kg", [52.5m, 50, 55])]);
        return new("adaptive", Plan(3), item.Id, "kg", new("double", 2.5m, null, null, null, null),
            gym, [Session(2, latest), Session(1, older)], exercise);
    }

    private static WorkoutSet[] Sets(EngineInput input, int session = 0) =>
        input.History[session].Data.Entries[0].Sets;

    private static EngineResult Check(EngineInput input, string status, string reason)
    {
        var result = EnixEngine.Evaluate(input);
        Assert.Equal("ENIX-PROG-01", result.RuleVersion);
        Assert.Equal(status, result.Status);
        Assert.Equal(reason, result.Reason);
        if (status != "suggest")
        {
            Assert.Null(result.ProposedWeight);
            Assert.Empty(result.ProposedReps);
        }
        return result;
    }

    [Fact]
    public void DP_A_NoHistoryAndOneSuccessAreNotTwoPerformances()
    {
        var input = Sample();
        Check(input with { History = [] }, "insufficient", "noHistory");
        var single = Check(input with { History = [input.History[0]] }, "insufficient", "needTwo");
        Assert.Equal(Id(2), Assert.Single(single.Sources).SessionId);
        Check(input with { History = [input.History[0] with { Plan = null }] }, "conflict", "changed");
        Sets(input)[1] = Sets(input)[1] with { Done = false };
        Check(input with { History = [input.History[0]] }, "insufficient", "incomplete");
    }

    [Fact]
    public void DP_B_TwoFullPerformancesChooseNearestStepAndPreserveEvidence()
    {
        var input = Sample();
        var result = Check(input, "suggest", "increase");
        Assert.Equal(50m, result.OriginalWeight);
        Assert.Equal(52.5m, result.ProposedWeight);
        Assert.Equal(new[] { 6, 6 }, result.OriginalReps);
        Assert.Equal(new[] { 6, 6 }, result.ProposedReps);
        Assert.Equal(new[] { 50m, 52.5m, 55m }, result.AvailableWeights);
        Assert.Equal(new[] { Id(1), Id(2) }, result.Sources.Select(s => s.SessionId));
        Assert.Equal(1, result.ExerciseVersion);
        Assert.Equal(input.Exercise.Equipment, result.Equipment);
        Assert.Equal(new[] { Id(10), Id(11) }, result.Goals.Select(g => g.Id));
        Assert.All(result.Sources, source =>
        {
            Assert.Equal(3, source.Revision);
            Assert.Equal(Id(20), source.EntryId);
            Assert.Equal("kg", source.Unit);
            Assert.Equal(new[] { Id(10), Id(11) }, source.SetIds);
            Assert.Equal(new[] { true, true }, source.Done);
            Assert.Equal(new int?[] { 8, 8 }, source.Reps);
            Assert.Equal(new decimal?[] { 50, 50 }, source.Weights);
        });
    }

    [Fact]
    public void DP_C_AddsOneRepOnlyToTheFirstSetBelowTheLimitAtTheExistingWeight()
    {
        var input = Sample(7, 7);
        var result = Check(input, "suggest", "addRep");
        Assert.Equal(50m, result.ProposedWeight);
        Assert.Equal(new[] { 6, 6 }, result.OriginalReps);
        Assert.Equal(new[] { 8, 8 }, result.ProposedReps);
        Sets(input)[1] = Sets(input)[1] with { Reps = 6 };
        Assert.Equal(new[] { 7, 7 }, Check(input, "suggest", "addRep").ProposedReps);
        Check(input with { Gym = null }, "insufficient", "noGym");
    }

    [Fact]
    public void DP_D_TheNextAvailableWeightMustFitTheMaximumStep()
    {
        var input = Sample();
        input.Gym!.Items[1] = new("barbell", "kg", [50, 60]);
        Check(input, "hold", "step");
    }

    [Fact]
    public void DP_E_MissingEffortIsDistinctFromExceedingEitherTarget()
    {
        var input = Sample(rir: 2, rpe: 8.5m);
        Check(input, "suggest", "increase");
        var sets = Sets(input, 1);
        var work = sets[1];
        sets[1] = work with { Rir = 0 };
        Check(input, "hold", "effortLimit");
        sets[1] = work with { Rir = null };
        Check(input, "insufficient", "effortMissing");
        sets[1] = work with { Rpe = 9 };
        Check(input, "hold", "effortLimit");
        sets[1] = work with { Rpe = null };
        Check(input, "insufficient", "effortMissing");
    }

    [Fact]
    public void DP_F_ARevisionIsObservableEvenIfTheWeightSuggestionWouldStayTheSame()
    {
        var input = Sample();
        var original = Check(input, "suggest", "increase");
        input.History[1] = input.History[1] with { Revision = 4 };
        var changed = Check(input, "suggest", "increase");
        Assert.Equal(3, original.Sources[0].Revision);
        Assert.Equal(4, changed.Sources[0].Revision);
        Assert.NotEqual(JsonSerializer.Serialize(original), JsonSerializer.Serialize(changed));
        Sets(input, 1)[2] = Sets(input, 1)[2] with { Reps = 5 };
        Check(input, "hold", "belowRange");
        Assert.Equal(8, original.Sources[0].Reps[1]);
    }

    [Fact]
    public void DP_G_OneFullPerformanceNeedsConfirmation() =>
        Check(Sample(7, 8), "hold", "confirm");

    [Fact]
    public void ManualDeloadAndMissingOrMixedTargetsNeverSuggestAnIncrease()
    {
        var input = Sample();
        Check(input with { Mode = "manual" }, "manual", "manual");
        Check(input with { Options = input.Options with { Strategy = "manual" } }, "manual", "manual");
        Check(input with { Plan = input.Plan with { Deload = true } }, "hold", "deload");
        Check(input with { Exercise = input.Exercise with { Load = "perDumbbell" } }, "unsupported", "unsupported");
        var goals = input.Plan.Day.Items[0].Sets;
        goals[2] = goals[2] with { RepsMax = 9 };
        Check(input, "unsupported", "mixedTargets");
        goals[2] = goals[1] with { Id = Id(11), Rir = 3 };
        Check(input, "unsupported", "mixedTargets");
        goals[2] = goals[1] with { Id = Id(11), Weight = null };
        Check(input, "unsupported", "mixedTargets");
        goals[1] = goals[1] with { Weight = null };
        Check(input, "insufficient", "noWeight");
    }

    [Fact]
    public void LinearRequiresExactStepPercentageRoundsDownAndBothNeedTwoFullResults()
    {
        var input = Sample();
        var linear = input.Options with { Strategy = "linear", MaxStep = 5 };
        var percentage = linear with { Strategy = "percentage", Percent = 10 };
        Assert.Equal(55m, Check(input with { Options = linear }, "suggest", "increase").ProposedWeight);
        Assert.Equal(55m, Check(input with { Options = percentage }, "suggest", "increase").ProposedWeight);
        Check(input with { Options = linear with { MaxStep = 4 } }, "hold", "step");
        Check(input with { Options = percentage with { Percent = 4.9m } }, "hold", "step");
        foreach (var options in new[] { percentage with { Percent = 9.9m }, percentage with { MaxStep = 3 } })
            Assert.Equal(52.5m, Check(input with { Options = options }, "suggest", "increase").ProposedWeight);
        foreach (var options in new[] { linear, percentage })
            Check(Sample(7) with { Options = options }, "hold", "confirm");
    }

    [Fact]
    public void TotalAndCustomThresholdsMustHoldInEachPerformance()
    {
        var input = Sample(7);
        var total = input.Options with { Strategy = "total", Total = 15 };
        var custom = input.Options with { Strategy = "custom", Metric = "minReps", Threshold = 7 };
        Check(input with { Options = total }, "suggest", "increase");
        Check(input with { Options = total with { Total = 16 } }, "hold", "threshold");
        Check(input with { Options = custom }, "suggest", "increase");
        Check(input with { Options = custom with { Threshold = 8 } }, "hold", "threshold");
        var effort = custom with { Metric = "minRir", Threshold = 2.5m };
        Check(Sample() with { Options = effort }, "insufficient", "effortMissing");
        Check(Sample(rir: 2) with { Options = effort }, "hold", "threshold");
        Check(Sample(7, 8, 3) with { Options = effort }, "hold", "confirm");
        Check(Sample(rir: 2.5m) with { Options = effort }, "suggest", "increase");
    }

    [Fact]
    public void EffortRequiresATargetAndNeitherScaleIsInferred()
    {
        var input = Sample();
        var effort = input.Options with { Strategy = "effort" };
        Check(input with { Options = effort }, "insufficient", "effortTarget");
        Check(Sample(rir: 2) with { Options = effort }, "suggest", "increase");
        Check(Sample(rpe: 8) with { Options = effort }, "suggest", "increase");
        Check(Sample(8, 7, 2) with { Options = effort }, "hold", "confirm");
        var sets = Sets(input);
        sets[2] = sets[2] with { Rir = 0 };
        Check(input, "hold", "effortLimit");
        sets[2] = sets[2] with { Rir = null, Rpe = 10 };
        Check(input, "hold", "effortLimit");
        Check(Sample(8, 9), "hold", "threshold");
    }

    [Fact]
    public void OptionsUseOnlyTheSelectedTypedParametersWithinTheirBounds()
    {
        var input = Sample();
        var plain = input.Options;
        var percent = plain with { Strategy = "percentage" };
        var total = plain with { Strategy = "total" };
        var custom = plain with { Strategy = "custom", Metric = "minReps" };
        var rir = custom with { Metric = "minRir" };
        RuleOptions[] valid = [plain with { MaxStep = 0.001m }, plain with { MaxStep = 500 },
            percent with { Percent = 0.1m }, percent with { Percent = 100 },
            total with { Total = 1 }, total with { Total = 11988 },
            custom with { Threshold = 1 }, custom with { Threshold = 999 },
            rir with { Threshold = 0 }, rir with { Threshold = 10 }];
        foreach (var options in valid) Assert.True(EnixEngine.Valid(options));
        RuleOptions[] invalid = [plain with { Strategy = "unknown" }, plain with { MaxStep = 0 },
            plain with { MaxStep = 0.0001m }, plain with { MaxStep = 500.001m }, plain with { Total = 10 },
            plain with { Strategy = "manual", Percent = 1 }, plain with { Strategy = "linear", Threshold = 1 },
            plain with { Strategy = "effort", Metric = "minRir" }, percent, percent with { Percent = 0 },
            percent with { Percent = 1.01m }, percent with { Percent = 100.1m }, percent with { Percent = 5, Total = 1 },
            total, total with { Total = 0 }, total with { Total = 11989 }, total with { Total = 1, Percent = 1 },
            custom, custom with { Metric = "arbitrary()", Threshold = 1 }, custom with { Threshold = 0 },
            custom with { Threshold = 1.5m }, custom with { Threshold = 1000 }, custom with { Threshold = 1, Total = 1 },
            rir with { Threshold = -0.5m }, rir with { Threshold = 10.5m }, rir with { Threshold = 1.1m }];
        foreach (var options in invalid)
        {
            Assert.False(EnixEngine.Valid(options));
            Check(input with { Options = options }, "unsupported", "invalid");
        }
    }

    [Fact]
    public void IncompleteWorkNeverCountsDraftMeasurementsOrOlderHistory()
    {
        var input = Sample(8, 8, 2, 8);
        var sets = Sets(input);
        sets[2] = sets[2] with { Done = false };
        var older = input.History[1] with { Id = Id(3), FinishedAt = DateTimeOffset.UnixEpoch };
        var result = Check(input with { History = [.. input.History, older] }, "insufficient", "incomplete");
        var source = result.Sources[1];
        Assert.False(source.Done[1]);
        Assert.Null(source.Weights[1]);
        Assert.Null(source.Reps[1]);
        Assert.Null(source.Rir[1]);
        Assert.Null(source.Rpe[1]);
        Assert.Equal(Id(2), source.SessionId);
        var entry = input.History[0].Data.Entries[0];
        input.History[0].Data.Entries[0] = entry with { Sets = [sets[1]] };
        Check(input, "insufficient", "incomplete");
    }

    [Fact]
    public void HistoryRequiresTheSameExerciseSetupPlanAndEntry()
    {
        var input = Sample();
        var session = input.History[0];
        var plan = session.Plan!;
        var snapshot = session.Snapshots[0];
        var entry = session.Data.Entries[0];
        var older = input.History[1] with { Id = Id(3), FinishedAt = DateTimeOffset.UnixEpoch };
        WorkoutSession[] changed =
        [
            session with { Plan = null },
            session with { Plan = plan with { Reference = plan.Reference with { Version = 1 } } },
            session with { Plan = plan with { Reference = plan.Reference with { ProgramId = Id(99) } } },
            session with { Plan = plan with { Day = plan.Day with { Id = Id(99) } } },
            session with { Snapshots = [snapshot with { Version = 2 }] },
            session with { Snapshots = [snapshot with { Equipment = ["dumbbell"] }] },
            session with { Data = session.Data with { Entries = [entry with { Id = Id(99) }] } },
            session with { Data = session.Data with { Entries = [entry, entry with { Id = Id(99) }] } }
        ];
        foreach (var recent in changed)
            Check(input with { History = [older, recent, input.History[1]] }, "conflict", "changed");
        Check(input with { History = [session, session] }, "conflict", "changed");
        Check(input with { History = [session with { Plan = plan with { Deload = true } }, older] }, "hold", "deload");
        var mixed = Check(input with { History = [session with { Unit = "lb" }, older] }, "conflict", "unit");
        Assert.Equal("lb", mixed.Sources[1].Unit);
        var goals = plan.Day.Items[0].Sets;
        goals[1] = goals[1] with { RepsMin = 5 };
        Check(input, "conflict", "changed");
    }

    [Fact]
    public void NonstandardWorkAndChangedActualLoadsAreNotComparable()
    {
        var input = Sample();
        var sets = Sets(input);
        var set = sets[1];
        WorkoutSet[] unsupported = [set with { Role = "top" }, set with { Role = "backoff" },
            set with { Side = "left" }, set with { Amrap = true }, set with { DurationSeconds = 1 },
            set with { DistanceMeters = 1 }, set with
            {
                Structure = "drop", Weight = null, Reps = null, Segments = [new(50, 8, 0), new(45, 6, 10)]
            }];
        foreach (var value in unsupported)
        {
            sets[1] = value;
            Check(input, "unsupported", "unsupported");
        }
        sets[1] = set with { Weight = 52.5m };
        Check(input, "conflict", "changed");
        sets[1] = set with { Id = Id(777) };
        Check(input, "conflict", "changed");
    }

    [Fact]
    public void RequiresOneLoadableImplementAllSupportingEquipmentAndAPositiveGridInTheSameUnit()
    {
        var input = Sample();
        var gym = input.Gym!;
        Check(input with { Gym = null }, "insufficient", "noGym");
        Check(input with { Gym = gym with { Items = [gym.Items[1]] } }, "insufficient", "equipment");
        Check(input with { Exercise = input.Exercise with { Equipment = ["barbell", "machine"] } },
            "unsupported", "unsupported");
        gym.Items[1] = new("barbell", "lb", [50, 52.5m]);
        Check(input, "conflict", "unit");
        decimal[][] unavailable = [[], [51, 52], [50, 50, 52], [0, 50, 52], [50, 51.1234m]];
        foreach (var grid in unavailable)
        {
            gym.Items[1] = new("barbell", "kg", grid);
            Check(input, "insufficient", "equipment");
        }
    }

    [Fact]
    public void AGridInPoundsIsUsedAsRecordedForAllSupportedSingleImplements()
    {
        foreach (var equipment in new[] { "barbell", "dumbbell", "machine", "cable", "kettlebell" })
        {
            var input = Sample();
            var history = input.History.Select(s => s with
            {
                Unit = "lb",
                Snapshots = [s.Snapshots[0] with { Equipment = [equipment] }]
            }).ToArray();
            var result = Check(input with
            {
                Unit = "lb",
                History = history,
                Exercise = input.Exercise with { Equipment = [equipment] },
                Gym = new(Id(80), "Gym", [new(equipment, "lb", [50, 52.125m])])
            }, "suggest", "increase");
            Assert.Equal(52.125m, result.ProposedWeight);
            Assert.All(result.Sources, source => Assert.Equal("lb", source.Unit));
        }
    }

    [Fact]
    public void AStableTieBreakAndTheFiftySessionWindowDoNotDependOnInputOrder()
    {
        var input = Sample();
        var current = input.History[0];
        var tie = current with { Id = Id(5) };
        var shuffled = input with { History = [tie, .. input.History] };
        var before = JsonSerializer.Serialize(shuffled);
        var first = Check(shuffled, "suggest", "increase");
        Assert.Equal(before, JsonSerializer.Serialize(shuffled));
        var other = Check(input with { History = [.. input.History, tie] }, "suggest", "increase");
        Assert.Equal(JsonSerializer.Serialize(first), JsonSerializer.Serialize(other));
        Assert.Equal(new[] { Id(2), Id(5) }, first.Sources.Select(s => s.SessionId));

        var recent = Enumerable.Range(1, 49).Select(i => current with
        {
            Id = Id(100 + i),
            FinishedAt = current.FinishedAt!.Value.AddDays(i),
            Data = current.Data with { Entries = [current.Data.Entries[0] with { ExerciseId = Id(500) }] }
        });
        var active = current with { Id = Id(3), Status = "active", FinishedAt = null };
        var result = Check(input with { History = [active, .. recent, .. input.History] }, "insufficient", "needTwo");
        Assert.Equal(current.Id, Assert.Single(result.Sources).SessionId);
    }

    [Fact]
    public void BrzyckiIsRestrictedToTheCuratedBenchVersionAndExplicitEligibleObservations()
    {
        var input = Sample(rir: 0);
        var exercise = input.History[0].Snapshots[0];
        var set = Sets(input)[1];
        Assert.Equal(62.1m, Estimate.Brzycki(exercise, set));
        Assert.Equal(51.4m, Estimate.Brzycki(exercise, set with { Reps = 2 }));
        Assert.Equal(66.7m, Estimate.Brzycki(exercise, set with { Reps = 10 }));
        Assert.Equal(60.5m, Estimate.Brzycki(exercise, set with { Reps = 7, Weight = 50.375m }));
        Assert.Null(Estimate.Brzycki(exercise with { ExerciseId = Id(5) }, set));
        Assert.Null(Estimate.Brzycki(exercise with { Version = 2 }, set));
        Assert.Null(Estimate.Brzycki(exercise with { Load = "added" }, set));
        WorkoutSet[] invalid = [set with { Done = false }, set with { Reps = 1 }, set with { Reps = 11 },
            set with { Reps = null }, set with { Weight = null }, set with { Weight = 0 }, set with { Weight = -1 },
            set with { Weight = decimal.MaxValue },
            set with { Kind = "warmup" }, set with { Side = "left" }, set with { Role = "top" },
            set with { Structure = "myo" }, set with { Segments = [new(50, 2, 10)] },
            set with { Amrap = true }, set with { Rir = null, Rpe = 10 }, set with { Rir = 0.5m }];
        foreach (var value in invalid) Assert.Null(Estimate.Brzycki(exercise, value));
    }
}
