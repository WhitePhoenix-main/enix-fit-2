using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Progression;

public static class EnixEngine
{
    public const string RuleVersion = "ENIX-PROG-01";

    public static bool Valid(RuleOptions options)
    {
        if (options is not { MaxStep: > 0 and <= 500 } ||
            decimal.Round(options.MaxStep, 3) != options.MaxStep) return false;
        if (options.Strategy == "custom")
            return options.Percent == null && options.Total == null && options.Threshold is decimal threshold &&
                options.Metric switch
                {
                    "minReps" => threshold is >= 1 and <= 999 && threshold % 1 == 0,
                    "minRir" => threshold is >= 0 and <= 10 && threshold % 0.5m == 0,
                    _ => false
                };
        if (options.Threshold != null || options.Metric != null) return false;
        return options.Strategy switch
        {
            "percentage" => options.Total == null && options.Percent is decimal percent &&
                percent is >= 0.1m and <= 100 && decimal.Round(percent, 1) == percent,
            "total" => options.Percent == null && options.Total is >= 1 and <= 11988,
            "manual" or "linear" or "double" or "effort" => options.Percent == null && options.Total == null,
            _ => false
        };
    }

    public static EngineResult Evaluate(EngineInput input)
    {
        var (mode, plan, itemId, unit, options, gym, history, exercise) = input;
        var item = plan.Day.Items.FirstOrDefault(i => i.Id == itemId);
        var goals = item?.Sets.Where(goal => goal.Kind == "work").ToArray() ?? [];
        var goal = goals.FirstOrDefault();
        var weight = goal?.Weight;
        var reps = goals.Select(g => g.RepsMin).ToArray();
        EngineSource[] sources = [];
        decimal[] weights = [];

        EngineResult Result(string status, string reason, decimal? proposed = null, int[]? targets = null) =>
            new(RuleVersion, status, reason, weight, proposed, reps, targets ?? [], weights, sources,
                goals, exercise.Version, [.. exercise.Equipment]);

        if (!Valid(options) || mode is not ("manual" or "adaptive") || unit is not ("kg" or "lb") ||
            item == null || item.ExerciseId != exercise.Id || exercise.Version < 1)
            return Result("unsupported", "invalid");
        if (mode == "manual" || options.Strategy == "manual") return Result("manual", "manual");
        if (plan.Deload) return Result("hold", "deload");
        if (goal == null || exercise.Load != "total" || !Loadable(exercise.Equipment, out var equipment))
            return Result("unsupported", "unsupported");
        if (goals.Any(g => g.Weight != weight || g.RepsMin != goal.RepsMin || g.RepsMax != goal.RepsMax ||
            g.Rir != goal.Rir || g.Rpe != goal.Rpe)) return Result("unsupported", "mixedTargets");
        if (weight is not > 0) return Result("insufficient", "noWeight");
        if (options.Strategy == "effort" && goal.Rir == null && goal.Rpe == null)
            return Result("insufficient", "effortTarget");

        var gymIssue = WeightGrid(gym, equipment, exercise.Equipment, unit, weight.Value, out weights);
        var performances = Recent(history, exercise.Id);
        sources = performances.Select(p => p.Source()).ToArray();
        if (performances.Length == 0) return Result("insufficient", "noHistory");
        if (performances.Length == 2 && performances[0].Session.Id == performances[1].Session.Id)
            return Result("conflict", "changed");
        foreach (var performance in performances)
        {
            if (performance.Session.Unit != unit) return Result("conflict", "unit");
            if (performance.Session.Plan?.Deload == true) return Result("hold", "deload");
            if (!performance.Comparable(input, goals)) return Result("conflict", "changed");
            if (performance.Sets.Length < goals.Length || performance.Sets.Any(s => !s.Done))
                return Result("insufficient", "incomplete");
            if (!performance.Sets.All(RegularWork)) return Result("unsupported", "unsupported");
            if (performance.Sets.Any(s => s.Reps == null || s.Weight == null))
                return Result("insufficient", "incomplete");
            if (performance.Sets.Any(s => s.Weight != weight) ||
                !performance.Sets.Select(s => s.Id).SequenceEqual(goals.Select(g => g.Id)))
                return Result("conflict", "changed");
        }

        var sets = performances.SelectMany(p => p.Sets).ToArray();
        var needsRir = goal.Rir != null || options.Metric == "minRir";
        if (sets.Any(s => (needsRir && s.Rir == null) || (goal.Rpe != null && s.Rpe == null)))
            return Result("insufficient", "effortMissing");
        // RIR and RPE are independent observations. Neither fills gaps in the other.
        if (sets.Any(s => s.Rir < goal.Rir || s.Rpe > goal.Rpe ||
            (goal.Rir == null && goal.Rpe == null && (s.Rir == 0 || s.Rpe == 10))))
            return Result("hold", "effortLimit");
        if (sets.Any(s => s.Reps < goal.RepsMin)) return Result("hold", "belowRange");
        if (sets.Any(s => s.Reps > goal.RepsMax)) return Result("hold", "threshold");
        if (performances.Length == 1) return Result("insufficient", "needTwo");
        if (gymIssue != null) return Result(gymIssue == "unit" ? "conflict" : "insufficient", gymIssue);

        switch (options.Strategy)
        {
            case "total":
                if (performances.Any(p => p.Sets.Sum(s => s.Reps) < options.Total))
                    return Result("hold", "threshold");
                break;
            case "custom" when options.Metric == "minReps":
                if (sets.Any(s => s.Reps < options.Threshold)) return Result("hold", "threshold");
                break;
            default:
                if (options.Metric == "minRir" && sets.Any(s => s.Rir < options.Threshold))
                    return Result("hold", "threshold");
                if (options.Strategy == "double")
                {
                    var latest = performances[^1].Sets.Select(s => s.Reps!.Value).ToArray();
                    var index = Array.FindIndex(latest, value => value < goal.RepsMax);
                    if (index >= 0)
                    {
                        latest[index]++;
                        return Result("suggest", "addRep", weight, latest);
                    }
                }
                if (sets.Any(s => s.Reps != goal.RepsMax)) return Result("hold", "confirm");
                break;
        }

        var limit = weight.Value + options.MaxStep;
        var candidates = weights.Where(w => w > weight && w <= limit);
        var proposed = options.Strategy switch
        {
            "linear" => candidates.FirstOrDefault(w => w == limit),
            "percentage" => candidates.LastOrDefault(w => w * 100 <= weight * (100 + options.Percent)),
            _ => candidates.FirstOrDefault()
        };
        return proposed == 0 ? Result("hold", "step") : Result("suggest", "increase", proposed, [.. reps]);
    }

    internal static bool RegularWork(WorkoutSet set) => set.Done && set.Kind == "work" &&
        set.Role == "normal" && set.Side == "both" && set.Structure == "regular" && !set.Amrap &&
        set.Segments.Length == 0 && set.DurationSeconds == null && set.DistanceMeters == null;

    private static bool Loadable(string[] equipment, out string implement)
    {
        var items = equipment.Where(key => key != "bench").ToArray();
        implement = items.Length == 1 ? items[0] : "";
        return implement is "barbell" or "dumbbell" or "machine" or "cable" or "kettlebell";
    }

    private static string? WeightGrid(Gym? gym, string equipment, string[] required, string unit, decimal current,
        out decimal[] weights)
    {
        weights = [];
        if (gym == null) return "noGym";
        if (required.Any(key => gym.Items.Count(item => item.Equipment == key) != 1)) return "equipment";
        var series = gym.Items.First(item => item.Equipment == equipment);
        if (series.Unit != unit) return "unit";
        if (series.Weights.Any(w => w is <= 0 or > 99999.999m || decimal.Round(w, 3) != w) ||
            series.Weights.Distinct().Count() != series.Weights.Length) return "equipment";
        weights = series.Weights.Order().ToArray();
        return weights.Contains(current) ? null : "equipment";
    }

    // Apply the window before finding the exercise, and select before checking compatibility.
    // A changed or incomplete recent session must not silently expose a more favorable older pair.
    private static Performance[] Recent(WorkoutSession[] history, Guid exerciseId) =>
        history.Where(s => s.Status == "completed" && s.FinishedAt.HasValue)
            .OrderByDescending(s => s.FinishedAt).ThenByDescending(s => s.Id).Take(50)
            .Where(s => s.Data.Entries.Any(e => e.ExerciseId == exerciseId))
            .Take(2).Reverse().Select(session =>
            {
                var entries = session.Data.Entries.Where(e => e.ExerciseId == exerciseId).ToArray();
                return new Performance(session, entries[0], entries.Length > 1,
                    entries[0].Sets.Where(s => s.Kind == "work").ToArray());
            }).ToArray();

    private sealed record Performance(WorkoutSession Session, WorkoutEntry Entry, bool Ambiguous, WorkoutSet[] Sets)
    {
        public EngineSource Source() => new(Session.Id, Session.Revision, Session.FinishedAt!.Value, Entry.Id,
            Sets.Select(s => s.Id).ToArray(), Sets.Select(s => s.Done).ToArray(),
            Sets.Select(s => s.Done ? s.Weight : null).ToArray(), Sets.Select(s => s.Done ? s.Reps : null).ToArray(),
            Sets.Select(s => s.Done ? s.Rir : null).ToArray(), Sets.Select(s => s.Done ? s.Rpe : null).ToArray(),
            Session.Unit);

        public bool Comparable(EngineInput input, PlanGoal[] goals)
        {
            var plan = Session.Plan;
            if (Ambiguous || plan == null || plan.Reference.ProgramId != input.Plan.Reference.ProgramId ||
                plan.Reference.Version != input.Plan.Reference.Version || plan.Day.Id != input.Plan.Day.Id ||
                Entry.Id != input.ItemId) return false;
            var item = plan.Day.Items.FirstOrDefault(i => i.Id == input.ItemId);
            if (item == null || item.ExerciseId != Entry.ExerciseId ||
                !item.Sets.Where(g => g.Kind == "work").SequenceEqual(goals)) return false;
            var snapshot = Session.Snapshots.FirstOrDefault(s => s.EntryId == Entry.Id);
            return snapshot != null && snapshot.ExerciseId == Entry.ExerciseId &&
                snapshot.Version == input.Exercise.Version && snapshot.Load == input.Exercise.Load &&
                snapshot.Equipment.Order(StringComparer.Ordinal)
                    .SequenceEqual(input.Exercise.Equipment.Order(StringComparer.Ordinal));
        }
    }
}
