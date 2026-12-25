using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed class PlannerRuleTests
{
    private static Guid Id(int value) => new(value, 0, 0, new byte[8]);
    private static readonly DateOnly Start = new(2026, 1, 1);
    private static readonly ExerciseText Name = new("Exercise", [], []);
    private static Exercise Movement(int id, string movement, string[] primary, params string[] equipment) =>
        new(Id(id), 1, Name, Name, primary, [], equipment.Length == 0 ? ["none"] : equipment, movement,
            equipment.Length == 0 ? "bodyweight" : "total", [], "", "", false);

    private static Exercise[] Catalog() =>
    [
        Movement(1, "squat", ["quads", "glutes"]),
        Movement(2, "horizontalPush", ["chest"]) with { Secondary = ["triceps"] },
        Movement(3, "horizontalPush", ["chest"], "bench", "barbell"),
        Movement(4, "curl", ["biceps"], "dumbbell"),
        Movement(5, "pull", ["back"], "band") with { Custom = true },
        Movement(6, "hinge", ["hamstrings", "glutes"], "barbell")
    ];

    private static PlannerRequest Request() => new("strength", "new", 3, 40, "floating", 1, [], Start,
        "kg", "UTC", "ru", null, [], [], [], [], [], null, 0, []);

    private static PlannerPreview Generate(PlannerRequest request, Exercise[]? catalog = null,
        WorkoutSession[]? history = null, Gym? gym = null) =>
        PlannerRules.Build(Id(100), request, catalog ?? Catalog(), gym, history ?? [], null);

    private static PlanItem Item(int n, int exercise) => new(Id(100 + n), Id(exercise), null, "double", 2, 60,
        [new(Id(1000 + n * 10), "work", null, 10, 15, 2, 8), new(Id(1001 + n * 10), "work", null, 10, 15, 1, 9)]);

    private static ProgramView Program(params PlanItem[] items)
    {
        var day = new PlanDay(Id(51), "A", null, items);
        var block = new PlanBlock(Id(50), "Block", ["quads"], [new(0, false), new(-20, true)], [day]);
        return new(Id(30), 4, 2, new("Plan", "floating", Start, "UTC", "kg", [block]), null, []);
    }

    private static PlannerPreview Optimize(ProgramView program, PlannerRequest request, params string[] selected) =>
        PlannerRules.Build(Id(100), request with
        {
            ProgramId = program.Id,
            BaseRevision = program.Revision,
            SelectedIds = selected
        }, Catalog(), null, [], program);

    private static WorkoutSession Session(int n)
    {
        var set = new WorkoutSet(Id(301), true, 55, 9, null, null, null, null, "work", "normal", "both",
            false, "regular", "", []);
        var entry = new WorkoutEntry(Id(300), Id(3), 0, "", [set]);
        var snapshot = new ExerciseSnapshot(entry.Id, Id(3), 1, "Жим", "Bench", "total",
            ["chest"], [], ["barbell", "bench"]);
        var end = DateTimeOffset.UnixEpoch.AddDays(n);
        return new(Id(n), 2, "completed", end.AddMinutes(-30), end, null, 0, "UTC", "lb", null,
            new("Day", "", [entry], null, 0), [snapshot]);
    }

    private static ProgramPlan Valid(PlannerPreview result)
    {
        Assert.Equal("ENIX-PLAN-02", result.RuleVersion);
        Assert.DoesNotContain(result.Issues, i => i.Blocking);
        Assert.NotNull(result.Draft);
        Assert.True(ProgramRules.ValidPlan(result.Draft));
        return result.Draft;
    }

    [Fact]
    public void R04_EditorialWeekIncludesBackHingeAndBothPullDirectionsWithinFourteenMinutes()
    {
        var catalog = EditorialCatalog.Load().Exercises.ToArray();
        var request = Request() with
        {
            Mode = "fixed", CycleDays = 3, Weekdays = [1, 3, 5], Minutes = 14,
            Equipment = ["barbell", "dumbbell", "bench", "cable", "pullupBar"]
        };
        var preview = Generate(request, catalog);
        var exercises = preview.Days.SelectMany(d => d.Picks)
            .Select(p => catalog.Single(e => e.Id == p.ExerciseId)).ToArray();
        Assert.Contains(exercises, e => e.Movement == "horizontalPull");
        Assert.Contains(exercises, e => e.Movement == "verticalPull" && e.Equipment.Contains("cable"));
        Assert.Contains(exercises, e => e.Movement == "hinge");
        Assert.Contains(exercises, e => e.Movement == "squat");
        Assert.Contains(exercises, e => e.Movement == "horizontalPush");
        Assert.DoesNotContain(preview.Issues, i => i.Code is "noPull" or "noHinge");
        Assert.All(preview.Days, day => Assert.InRange(day.Seconds, 1, 14 * 60));
        Assert.Equal(JsonSerializer.Serialize(preview),
            JsonSerializer.Serialize(Generate(request, catalog.Reverse().ToArray())));
        Valid(preview);
    }

    private static Exercise[] ExpandedCatalog() =>
    [
        Movement(1, "squat", ["quads", "glutes"]),
        Movement(2, "squat", ["quads", "glutes"], "dumbbell"),
        Movement(3, "horizontalPush", ["chest"]),
        Movement(4, "curl", ["biceps"], "dumbbell"),
        Movement(5, "horizontalPull", ["back"], "dumbbell") with { Load = "perDumbbell" },
        Movement(6, "verticalPull", ["back"], "pullupBar") with { Load = "bodyweight" },
        Movement(7, "verticalPull", ["back"], "cable"),
        Movement(8, "hinge", ["hamstrings", "glutes"], "dumbbell") with { Load = "perDumbbell" }
    ];

    [Fact]
    public void R04_ScarcePlacesGoToMissingPatternsUnlessTheUserExplicitlyWantsACurl()
    {
        var catalog = ExpandedCatalog();
        var request = Request() with { CycleDays = 2, Minutes = 14, Equipment = ["dumbbell", "pullupBar", "cable"] };
        var result = Generate(request, catalog);
        var picks = result.Days.SelectMany(d => d.Picks).Select(p => p.ExerciseId).ToArray();
        Assert.DoesNotContain(Id(4), picks);
        Assert.Contains(Id(8), picks);
        Assert.Contains(Id(5), picks);
        Assert.DoesNotContain(result.Issues, i => i.Code is "noPull" or "noHinge");
        Valid(result);
        foreach (var requested in new[] { request with { PreferredIds = [Id(4)] }, request with { Priorities = ["biceps"] } })
        {
            var explicitCurl = Generate(requested, catalog);
            Valid(explicitCurl);
            Assert.Single(explicitCurl.Days.SelectMany(d => d.Picks), pick => pick.ExerciseId == Id(4));
            Assert.Contains(explicitCurl.Issues, i => !i.Blocking && i.Code is "noPull" or "noHinge");
        }
    }

    [Fact]
    public void R04_ExclusionsDistinguishAllPullsFromOneDirectionAndPreferCableForANewUser()
    {
        var catalog = ExpandedCatalog();
        var request = Request() with
        {
            Equipment = ["pullupBar", "cable", "dumbbell"], Priorities = ["back"],
            ExcludedMovements = ["horizontalPull"]
        };
        var selected = Generate(request, catalog);
        Assert.Contains(selected.Days[0].Picks, p => p.ExerciseId == Id(7));
        Assert.DoesNotContain(selected.Days[0].Picks, p => p.ExerciseId == Id(5) || p.ExerciseId == Id(6));
        Assert.DoesNotContain(selected.Issues, issue => issue.Code == "noPull");
        Valid(selected);
        var longer = Generate(request with { CycleDays = 5 }, catalog);
        Assert.DoesNotContain(longer.Days.SelectMany(d => d.Picks), pick => pick.ExerciseId == Id(6));
        Valid(longer);
        var noCable = Generate(request with { Equipment = ["pullupBar"] }, catalog);
        Assert.Contains(noCable.Days[0].Picks, p => p.ExerciseId == Id(6));
        Valid(noCable);
        var preferred = Generate(request with { PreferredIds = [Id(6)] }, catalog);
        Assert.Contains(preferred.Days[0].Picks, p => p.ExerciseId == Id(6));
        Valid(preferred);
        var all = Generate(request with { ExcludedMovements = ["pull"], PreferredIds = [Id(5)] }, catalog);
        Assert.Null(all.Draft);
        Assert.Contains(all.Issues, i => i.Blocking && i.Code == "preferredExcluded");
        Assert.Contains(all.Issues, i => i.Blocking && i.Code == "priority" && i.Muscle == "back");
        Assert.Contains(all.Issues, i => !i.Blocking && i.Code == "noPull");
        Assert.DoesNotContain(all.Days[0].Picks, pick => pick.ExerciseId == Id(5) ||
            pick.ExerciseId == Id(6) || pick.ExerciseId == Id(7));
    }

    [Fact]
    public void R04_OptimizerKeepsMajorMovementsWhenAddingAnExplicitMissingPriority()
    {
        var original = Program(Item(1, 1), Item(2, 2), Item(3, 4));
        var request = Request() with { Priorities = ["back"], Equipment = ["band", "dumbbell"] };
        var before = JsonSerializer.Serialize(original);
        var preview = Optimize(original, request);
        Assert.Null(preview.Draft);
        var priority = Assert.Single(preview.Patches, p => p.Reason == "priority");
        Assert.Equal(Id(4), priority.Before.ExerciseId);
        Assert.Equal(Id(5), priority.After.ExerciseId);
        var result = Valid(Optimize(original, request, priority.Id));
        Assert.Equal(new[] { Id(1), Id(2), Id(5) }, result.Blocks[0].Days[0].Items.Select(i => i.ExerciseId));
        Assert.Equal(before, JsonSerializer.Serialize(original));
        var preserve = Optimize(original, request with { PreferredIds = [Id(4)] });
        Assert.DoesNotContain(preserve.Patches, p => p.Before.ExerciseId == Id(4) && p.Reason == "priority");
    }

    [Theory]
    [InlineData("barbellRow", "dumbbellRow")]
    [InlineData("romanianDeadlift", "dumbbellRdl")]
    public void R04_EquipmentReplacementPreservesDirectionAndNeverCopiesTotalWeightToADumbbell(
        string original, string alternative)
    {
        var catalog = EditorialCatalog.Load().Exercises.ToArray();
        var from = catalog.Single(e => e.Media == original);
        var to = catalog.Single(e => e.Media == alternative);
        Assert.Equal("total", from.Load);
        Assert.Equal("perDumbbell", to.Load);
        var item = Item(1, 1) with { ExerciseId = from.Id };
        item.Sets[0] = item.Sets[0] with { Weight = 52.5m };
        var source = Program(item);
        var request = Request() with { ProgramId = source.Id, BaseRevision = source.Revision, Equipment = ["dumbbell"] };
        PlannerPreview Preview(PlannerRequest input) => PlannerRules.Build(Id(100), input, catalog, null, [], source);
        var patch = Assert.Single(Preview(request).Patches);
        Assert.Equal("equipment", patch.Reason);
        var day = Valid(Preview(request with { SelectedIds = [patch.Id] })).Blocks[0].Days[0];
        var replacement = Assert.Single(day.Items);
        Assert.Equal(to.Id, replacement.ExerciseId);
        Assert.All(replacement.Sets, goal => Assert.Null(goal.Weight));
        Assert.Equal(52.5m, item.Sets[0].Weight);
    }

    [Fact]
    public void R04_OptimizerRespectsExistingPullsAndRechecksExcludedDirectionsInBothPositions()
    {
        var original = Program(Item(1, 6), Item(2, 1) with { AlternativeId = Id(5) });
        var request = Request() with
        {
            ProgramId = original.Id, BaseRevision = original.Revision,
            Equipment = ["dumbbell", "pullupBar", "cable"]
        };
        PlannerPreview Preview(PlannerRequest input) =>
            PlannerRules.Build(Id(100), input, ExpandedCatalog(), null, [], original);
        var initial = Preview(request);
        Assert.Same(original.Plan, Valid(initial));
        Assert.All(initial.Patches, patch => Assert.Equal(patch.Before.ExerciseId, patch.After.ExerciseId));
        Assert.DoesNotContain(initial.Issues, issue => issue.Code == "noPull");

        var horizontal = Preview(request with { ExcludedMovements = ["horizontalPull"] });
        Assert.Null(horizontal.Draft);
        Assert.Contains(horizontal.Issues, i => i.Code == "alternative" && i.ExerciseId == Id(5));
        Assert.DoesNotContain(horizontal.Issues, i => i.Code == "excluded");
        var excluded = request with { ExcludedMovements = ["pull"] };
        var both = Preview(excluded);
        var remove = Assert.Single(both.Patches, p => p.Reason == "alternative");
        var replace = Assert.Single(both.Patches, p => p.Reason == "excluded");
        Assert.Null(Preview(excluded with { SelectedIds = [remove.Id] }).Draft);
        var accepted = Preview(excluded with { SelectedIds = [remove.Id, replace.Id] });
        var result = Valid(accepted).Blocks[0].Days[0].Items;
        Assert.Null(result[1].AlternativeId);
        Assert.DoesNotContain(result[0].ExerciseId, new[] { Id(5), Id(6), Id(7) });
        Assert.Contains(accepted.Issues, issue => !issue.Blocking && issue.Code == "noPull");
    }

    [Fact]
    public void G01_FixedPlanIsDeterministicAndUsesTheEntireEquipmentList()
    {
        var gym = new Gym(Id(80), "Gym", [new("barbell", "lb", [55]), new("band", "kg", [])]);
        var request = Request() with
        {
            Goal = "hypertrophy",
            Mode = "fixed",
            Locale = "en",
            Unit = "lb",
            CycleDays = 3,
            Weekdays = [7, 3, 1],
            GymId = gym.Id,
            Experience = "regular",
            PreferredIds = [Id(5)],
            Priorities = ["back", "hamstrings"],
            ExcludedIds = [Id(1)],
            ExcludedMovements = ["curl"]
        };
        var result = Generate(request, gym: gym);
        var again = Generate(request with { Weekdays = [1, 7, 3] }, Catalog().Reverse().ToArray(), gym: gym);
        Assert.Equal(JsonSerializer.Serialize(result), JsonSerializer.Serialize(again));
        var plan = Valid(result);
        Assert.Equal("lb", plan.Unit);
        Assert.Equal("Hypertrophy", plan.Name);
        var block = Assert.Single(plan.Blocks);
        Assert.Equal(4, block.Weeks.Length);
        Assert.Equal(new int?[] { 1, 3, 7 }, block.Days.Select(d => d.Weekday));
        Assert.Equal(request.Priorities, block.Priorities);
        Assert.DoesNotContain(result.Issues, i => i.Code is "noPull" or "noHinge");
        Assert.Contains(result.Issues, i => i.Code == "noHistory");
        Assert.All(result.Days, day =>
        {
            Assert.Equal(1425, day.Seconds);
            Assert.Equal(3, day.Picks.Length);
            Assert.Contains(day.Picks, p => p.ExerciseId == Id(5) && p.Reasons.Contains("preferred"));
        });
        Assert.All(block.Days.SelectMany(d => d.Items), item =>
        {
            Assert.Contains(item.ExerciseId, new[] { Id(2), Id(5), Id(6) });
            Assert.Equal("manual", item.Strategy);
            Assert.Null(item.AlternativeId);
            Assert.Equal(90, item.RestSeconds);
            Assert.Equal(3, item.Sets.Length);
            Assert.All(item.Sets, goal =>
            {
                Assert.Equal("work", goal.Kind);
                Assert.Equal((8, 12), (goal.RepsMin, goal.RepsMax));
                Assert.Null(goal.Weight);
                Assert.Null(goal.Rir);
                Assert.Null(goal.Rpe);
            });
        });
    }

    [Fact]
    public void G01_PrioritiesArePrimaryAndUseTheSmallestFeasibleCover()
    {
        var catalog = new[]
        {
            Movement(1, "squat", ["quads"]),
            Movement(2, "squat", ["quads", "glutes"]),
            Movement(3, "horizontalPush", ["chest"]) with { Secondary = ["triceps"] }
        };
        var request = Request() with { Minutes = 10, CycleDays = 2, Priorities = ["quads", "glutes", "chest"] };
        var result = Generate(request, catalog);
        var block = Assert.Single(Valid(result).Blocks);
        Assert.Single(block.Weeks);
        Assert.All(block.Days, day => Assert.Null(day.Weekday));
        Assert.Equal(new[] { Id(2), Id(3) }, result.Days.Select(day => Assert.Single(day.Picks).ExerciseId));
        Assert.All(result.Days, day => Assert.Equal(570, day.Seconds));
        foreach (var muscle in new[] { "triceps", "back" })
        {
            var conflict = Generate(request with { Priorities = [muscle] }, catalog);
            Assert.Null(conflict.Draft);
            Assert.Contains(conflict.Issues, i => i.Blocking && i.Code == "priority" && i.Muscle == muscle);
        }
        var tight = Generate(request with { CycleDays = 1 }, catalog);
        Assert.Null(tight.Draft);
        Assert.Contains(tight.Issues, i => i.Code == "priority" && i.Muscle == "chest");
    }

    [Fact]
    public void G01_FrequencyLimitsItemsButDoesNotChangeTheFloatingCycle()
    {
        var request = Request() with { CycleDays = 2, Equipment = ["barbell", "band", "dumbbell"] };
        var threeVisits = Generate(request);
        var fourVisits = Generate(request with { Frequency = 4 });
        foreach (var result in new[] { threeVisits, fourVisits })
        {
            Assert.Equal(2, Valid(result).Blocks[0].Days.Length);
            Assert.All(result.Days, day =>
            {
                var movements = day.Picks.Select(p => Catalog().Single(e => e.Id == p.ExerciseId).Movement);
                Assert.Equal(day.Picks.Length, movements.Distinct().Count());
            });
        }
        Assert.All(threeVisits.Days, day => Assert.Equal(3, day.Picks.Length));
        Assert.All(fourVisits.Days, day => Assert.Equal(2, day.Picks.Length));
    }

    [Fact]
    public void G01_ExplicitConflictsAreNotSilentlyRelaxed()
    {
        var request = Request() with
        {
            PreferredIds = [Id(1), Id(2), Id(3)],
            ExcludedIds = [Id(1)],
            ExcludedMovements = ["horizontalPush"]
        };
        var empty = Generate(request);
        Assert.Null(empty.Draft);
        Assert.Empty(Assert.Single(empty.Days).Picks);
        Assert.Equal(0, empty.Days[0].Seconds);
        Assert.Contains(empty.Issues, i => i.Blocking && i.Code == "noExercise");
        Assert.All(request.PreferredIds, id =>
            Assert.Contains(empty.Issues, i => i.Blocking && i.Code == "preferredExcluded" && i.ExerciseId == id));
        var missing = Generate(Request() with { Equipment = ["barbell"], PreferredIds = [Id(3)] });
        Assert.Null(missing.Draft);
        Assert.Contains(missing.Issues, i => i.Blocking && i.Code == "preferredEquipment" && i.ExerciseId == Id(3));
        var tight = Generate(Request() with { Experience = "experienced", Minutes = 12 });
        Assert.Null(tight.Draft);
        Assert.Equal(735, tight.Days[0].Seconds);
        Assert.Contains(tight.Issues, i => i.Code == "time" && i.DayId == tight.Days[0].DayId);
        var fit = Generate(Request() with { Experience = "experienced", Minutes = 13, PreferredIds = [Id(1), Id(2)] });
        Valid(fit);
        Assert.Equal(735, Assert.Single(fit.Days).Seconds);
        Assert.Contains(fit.Issues, i => !i.Blocking && i.Code == "preferredMissing" && i.ExerciseId == Id(2));
    }

    [Fact]
    public void G01_OnlyComparableCompletedWorkInfluencesFamiliarityNeverWeight()
    {
        var request = Request() with { Equipment = ["barbell", "bench"], Minutes = 10 };
        var valid = Session(20);
        var second = Session(21) with { FinishedAt = valid.FinishedAt };
        var changed = Session(22);
        changed.Snapshots[0] = changed.Snapshots[0] with { Version = 2 };
        var wrongGear = Session(23);
        wrongGear.Snapshots[0] = wrongGear.Snapshots[0] with { Equipment = ["barbell"] };
        var warmup = Session(24);
        warmup.Data.Entries[0].Sets[0] = warmup.Data.Entries[0].Sets[0] with { Kind = "warmup" };
        var draft = Session(25);
        draft.Data.Entries[0].Sets[0] = draft.Data.Entries[0].Sets[0] with { Done = false };
        var wrongLoad = Session(26);
        wrongLoad.Snapshots[0] = wrongLoad.Snapshots[0] with { Load = "added" };
        WorkoutSession[] history = [valid, changed, wrongGear, warmup, draft, second, wrongLoad,
            Session(27) with { Status = "active" }, Session(28) with { FinishedAt = null }];
        var result = Generate(request, history: history);
        Assert.Equal(JsonSerializer.Serialize(result),
            JsonSerializer.Serialize(Generate(request, history: history.Reverse().ToArray())));
        Assert.Equal(7, result.HistoryCount);
        var pick = Assert.Single(Assert.Single(result.Days).Picks);
        Assert.Equal(Id(3), pick.ExerciseId);
        Assert.Contains("familiar", pick.Reasons);
        Assert.Equal(new[] { Id(21), Id(20) }, pick.SessionIds);
        Assert.All(Valid(result).Blocks[0].Days[0].Items[0].Sets, goal => Assert.Null(goal.Weight));
        var cold = Generate(request, history: [changed, draft, warmup, wrongGear, wrongLoad]);
        Assert.Contains(cold.Issues, i => i.Code == "noHistory");
        Assert.Equal(Id(1), Assert.Single(cold.Days[0].Picks).ExerciseId);
    }

    [Fact]
    public void G01_HistoryIsBoundedBeforeMatching()
    {
        var history = Enumerable.Range(1, 51).Select(Session).ToArray();
        foreach (var session in history.Skip(1))
            session.Snapshots[0] = session.Snapshots[0] with { Version = 2 };
        var result = Generate(Request() with { Equipment = ["bench", "barbell"] }, history: history);
        Assert.Equal(50, result.HistoryCount);
        Assert.All(result.Days[0].Picks, pick => Assert.Empty(pick.SessionIds));
        Assert.Contains(result.Issues, i => i.Code == "noHistory");
    }

    [Fact]
    public void G02_OneChosenTargetPreservesEveryOtherPositionAndAllExplicitEffortAndWeight()
    {
        var bench = Item(1, 3) with { AlternativeId = Id(2) };
        bench.Sets[0] = bench.Sets[0] with { Kind = "warmup", Weight = 25 };
        bench.Sets[1] = bench.Sets[1] with { Weight = 52.125m };
        var program = Program(bench, Item(2, 1));
        var before = JsonSerializer.Serialize(program);
        var request = Request() with { Equipment = ["barbell", "bench"] };
        var options = Optimize(program, request);
        Assert.Same(program.Plan, Valid(options));
        Assert.Equal(2, options.Patches.Length);
        var patch = options.Patches[0];
        Assert.Equal("targets", patch.Reason);
        Assert.Equal(64, patch.Id.Length);
        Assert.Equal(60, patch.SecondsDelta);
        Assert.Equal(bench.Id, patch.After.Id);
        Assert.Equal(bench.AlternativeId, patch.After.AlternativeId);
        Assert.Equal(bench.Group, patch.After.Group);
        Assert.Equal(bench.Strategy, patch.After.Strategy);
        Assert.Equal(bench.Sets[0], patch.After.Sets[0]);
        Assert.Equal(bench.Sets[1] with { RepsMin = 5, RepsMax = 8 }, patch.After.Sets[1]);
        var accepted = Optimize(program, request, patch.Id);
        Assert.Equal(JsonSerializer.Serialize(options.Patches), JsonSerializer.Serialize(accepted.Patches));
        var plan = Valid(accepted);
        var block = Assert.Single(plan.Blocks);
        Assert.Equal(program.Plan.Blocks[0].Weeks, block.Weeks);
        Assert.Equal(program.Plan.Blocks[0].Priorities, block.Priorities);
        var day = Assert.Single(block.Days);
        Assert.Equal(JsonSerializer.Serialize(patch.After), JsonSerializer.Serialize(day.Items[0]));
        Assert.Same(program.Plan.Blocks[0].Days[0].Items[1], day.Items[1]);
        Assert.Equal(options.Days[0].Seconds + patch.SecondsDelta, accepted.Days[0].Seconds);
        Assert.Equal(before, JsonSerializer.Serialize(program));
    }

    [Theory]
    [InlineData("equipment")]
    [InlineData("excluded")]
    public void G02_ReplacingAMovementResetsAllGoalsAndNeverTransfersWeight(string reason)
    {
        var bench = Item(1, 3) with { AlternativeId = Id(2) };
        bench.Sets[0] = bench.Sets[0] with { Kind = "warmup", Weight = 25 };
        bench.Sets[1] = bench.Sets[1] with { Weight = 50 };
        var program = Program(bench, Item(2, 1));
        var request = reason == "equipment" ? Request()
            : Request() with { Equipment = ["barbell", "bench"], ExcludedIds = [Id(3)] };
        var options = Optimize(program, request);
        Assert.Null(options.Draft);
        Assert.Contains(options.Issues, i => i.Blocking && i.Code == reason && i.ItemId == bench.Id);
        var required = Assert.Single(options.Patches, p => p.Reason == reason);
        var optional = Assert.Single(options.Patches, p => p.Reason == "targets");
        Assert.Null(Optimize(program, request, optional.Id).Draft);
        var accepted = Optimize(program, request, required.Id);
        var replacement = Valid(accepted).Blocks[0].Days[0].Items[0];
        Assert.Equal(Id(2), replacement.ExerciseId);
        Assert.NotEqual(bench.Id, replacement.Id);
        Assert.Null(replacement.AlternativeId);
        Assert.Equal(bench.Group, replacement.Group);
        Assert.Equal("manual", replacement.Strategy);
        Assert.Equal(2, replacement.Sets.Length);
        Assert.All(replacement.Sets, goal =>
        {
            Assert.DoesNotContain(bench.Sets, old => old.Id == goal.Id);
            Assert.Equal(new PlanGoal(goal.Id, "work", null, 5, 8, null, null), goal);
        });
        Assert.Equal(JsonSerializer.Serialize(required.After), JsonSerializer.Serialize(replacement));
        Assert.Equal(50m, bench.Sets[1].Weight);
    }

    [Fact]
    public void G02_ForbiddenAlternativeAndDuplicateNeedIndependentFixes()
    {
        var first = Item(1, 1) with { AlternativeId = Id(3) };
        var program = Program(first, Item(2, 1));
        var request = Request() with { Equipment = ["bench", "barbell"], ExcludedIds = [Id(3)] };
        var options = Optimize(program, request);
        Assert.Null(options.Draft);
        Assert.Contains(options.Issues, i => i.Code == "alternative" && i.ExerciseId == Id(3));
        Assert.Contains(options.Issues, i => i.Code == "duplicate" && i.ExerciseId == Id(1));
        var alt = Assert.Single(options.Patches, p => p.Reason == "alternative");
        Assert.Equal(first with { AlternativeId = null }, alt.After);
        var duplicate = Assert.Single(options.Patches, p => p.Reason == "duplicate");
        Assert.Null(Optimize(program, request, alt.Id).Draft);
        Assert.Null(Optimize(program, request, duplicate.Id).Draft);
        var fixedPlan = Optimize(program, request, duplicate.Id, alt.Id);
        Assert.Equal(JsonSerializer.Serialize(fixedPlan),
            JsonSerializer.Serialize(Optimize(program, request, alt.Id, duplicate.Id)));
        var items = Valid(fixedPlan).Blocks[0].Days[0].Items;
        Assert.NotEqual(items[0].ExerciseId, items[1].ExerciseId);
        Assert.DoesNotContain(items, item => item.ExerciseId == Id(3) || item.AlternativeId == Id(3));
        Assert.Equal(JsonSerializer.Serialize(options.Patches), JsonSerializer.Serialize(fixedPlan.Patches));
    }

    [Fact]
    public void G02_PrioritiesCoverAllBlocksWithoutRewritingTheSchedule()
    {
        var program = Program(Item(1, 1));
        var second = new PlanBlock(Id(60), "Second", ["chest"], [new(10, false)],
            [new(Id(61), "B", null, [Item(2, 2)])]);
        program = program with { Plan = program.Plan with { Blocks = [program.Plan.Blocks[0], second] } };
        var request = Request() with { Equipment = ["band"], Priorities = ["quads", "back", "glutes"] };
        var options = Optimize(program, request);
        Assert.Null(options.Draft);
        Assert.Contains(options.Issues, i => i.Code == "priority" && i.Muscle == "back");
        var patch = Assert.Single(options.Patches, p => p.Reason == "priority");
        Assert.Equal(second.Id, patch.BlockId);
        Assert.Equal(Id(5), patch.After.ExerciseId);
        var plan = Valid(Optimize(program, request, patch.Id));
        Assert.Equal(program.Plan.StartOn, plan.StartOn);
        Assert.Equal(program.Plan.Mode, plan.Mode);
        Assert.Equal(program.Plan.Blocks[0].Days[0].Items[0], plan.Blocks[0].Days[0].Items[0]);
        Assert.Equal(second.Weeks, plan.Blocks[1].Weeks);
        Assert.Equal(second.Priorities, plan.Blocks[1].Priorities);
        Assert.Equal(second.Days[0].Id, plan.Blocks[1].Days[0].Id);
    }

    [Fact]
    public void G02_TimeTrimmingKeepsWarmupAndAtLeastOneWorkSetOrRemainsBlocked()
    {
        var item = Item(1, 1);
        var warmup = item.Sets[0] with { Id = Id(501), Kind = "warmup" };
        item = item with { Sets = [warmup, .. item.Sets] };
        var request = Request() with { Minutes = 10 };
        var program = Program(item);
        var options = Optimize(program, request);
        Assert.Null(options.Draft);
        Assert.Contains(options.Issues, i => i.Code == "time");
        var trim = Assert.Single(options.Patches);
        Assert.Equal("time", trim.Reason);
        Assert.Equal(-105, trim.SecondsDelta);
        var fit = Optimize(program, request, trim.Id);
        Assert.Equal(510, fit.Days[0].Seconds);
        Assert.Equal(new[] { warmup, item.Sets[1] }, Valid(fit).Blocks[0].Days[0].Items[0].Sets);
        var impossible = Program(item with { RestSeconds = 600 });
        var proposal = Assert.Single(Optimize(impossible, request).Patches);
        var shortDay = Optimize(impossible, request, proposal.Id);
        Assert.Null(shortDay.Draft);
        Assert.Contains(shortDay.Issues, i => i.Blocking && i.Code == "time");
        Assert.Equal(2, proposal.After.Sets.Length);
    }

    [Fact]
    public void G02_UnknownDuplicateAndStaleSelectionsAreRejected()
    {
        var program = Program(Item(1, 1));
        var request = Request();
        var id = Assert.Single(Optimize(program, request).Patches).Id;
        var newer = program with { Revision = program.Revision + 1 };
        var faults = new[]
        {
            Assert.Throws<EngineFault>(() => Optimize(program, request, "forged")),
            Assert.Throws<EngineFault>(() => Optimize(program, request, id, id)),
            Assert.Throws<EngineFault>(() => Optimize(newer, request, id)),
            Assert.Throws<EngineFault>(() => Optimize(program, request with { Goal = "hypertrophy" }, id)),
            Assert.Throws<EngineFault>(() => Generate(request with { SelectedIds = [id] }))
        };
        Assert.All(faults, fault =>
        {
            Assert.Equal(400, fault.Status);
            Assert.Equal("invalid_selection", fault.Code);
        });
    }
}
