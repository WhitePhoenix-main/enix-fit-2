using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Progression;

public static partial class EnixEngine
{
    private sealed record Issue(string Status, string Reason);
    private sealed record Performance(EngineSource Source, WorkoutSet[] Sets, Issue? Problem);

    // Select attempts by the immutable launch snapshot before inspecting their results.
    // Removing the entry during a session or substituting an exercise is still an attempt.
    internal static IEnumerable<WorkoutSession> Attempts(WorkoutSession[] history, Guid program, Guid day, Guid item) =>
        history.Where(s => s.Status == "completed" && s.FinishedAt.HasValue)
            .OrderByDescending(s => s.FinishedAt).ThenByDescending(s => s.Id).Take(50)
            .Where(s => s.Plan is { } plan && plan.Reference.ProgramId == program && plan.Day.Id == day &&
                plan.Day.Items.Any(position => position.Id == item));

    // Only an uninterrupted sequence of recorded baseline changes can bridge plan versions.
    // An ordinary publication (including a coach edit) never implicitly carries evidence over.
    internal static (int FirstVersion, BaselineChange? Baseline) Lineage(PlanReference plan, Guid item,
        BaselineChange[] changes)
    {
        var first = plan.Version;
        BaselineChange? baseline = null;
        foreach (var change in changes.Where(c => c.ProgramId == plan.ProgramId && c.Version <= plan.Version)
            .OrderByDescending(c => c.Version))
        {
            if (change.Version != first) break;
            if (change.ItemId == item) baseline ??= change;
            first--;
        }
        return (first, baseline);
    }

    internal static bool SupportsBase(EngineInput input, EngineCard card, int currentVersion, WorkoutSession session)
    {
        var (first, baseline) = Lineage(card.Reference with { Version = currentVersion }, card.ItemId, input.Changes);
        if (card.Reference.Version < first || card.Reference.Version > currentVersion ||
            card.Reference.Version < baseline?.Version) return false;
        var day = input.Plan.Day.Id;
        if (Attempts(input.History, card.Reference.ProgramId, day, input.ItemId).FirstOrDefault()?.Id != session.Id)
            return false;
        var entry = session.Data.Entries.SingleOrDefault(e => e.Id == input.ItemId);
        var sets = entry?.Sets.Where(s => s.Kind == "work").ToArray() ?? [];
        var weight = card.AcceptedWeight!.Value;
        var adjusted = card.Result.Goals.Select(g => g with { Weight = weight }).ToArray();
        var change = new BaselineChange(card.Reference.ProgramId, currentVersion + 1, input.ItemId, card.Id,
            session.Id, session.Revision, weight);
        // Use the same effort, repetition, type, source and snapshot checks as the next calculation.
        return CheckAttempt(input, adjusted, session, entry, sets, first, change) == null;
    }

    private static Performance[] Recent(EngineInput input, PlanGoal[] goals)
    {
        var reference = input.Plan.Reference;
        var (first, baseline) = Lineage(reference, input.ItemId, input.Changes);
        var sessions = Attempts(input.History, reference.ProgramId, input.Plan.Day.Id, input.ItemId).Take(2).ToArray();
        var duplicate = sessions.Length == 2 && sessions[0].Id == sessions[1].Id;
        // The performance explicitly adopted as a baseline is the first of a new pair.
        // Never fill its second place using an attempt at the previous load.
        if (!duplicate && sessions.Length == 2 && sessions[0].Id == baseline?.SessionId)
            sessions = [sessions[0]];
        return sessions.Reverse().Select(session =>
        {
            var entries = session.Data.Entries.Where(e => e.Id == input.ItemId).ToArray();
            var sets = entries.FirstOrDefault()?.Sets.Where(set => set.Kind == "work").ToArray() ?? [];
            var issue = duplicate || entries.Length > 1 ? new Issue("conflict", "changed") :
                CheckAttempt(input, goals, session, entries.FirstOrDefault(), sets, first, baseline);
            var source = new EngineSource(session.Id, session.Revision, session.FinishedAt!.Value, input.ItemId,
                sets.Select(s => s.Id).ToArray(), sets.Select(s => s.Done).ToArray(),
                sets.Select(s => s.Done ? s.Weight : null).ToArray(), sets.Select(s => s.Done ? s.Reps : null).ToArray(),
                sets.Select(s => s.Done ? s.Rir : null).ToArray(), sets.Select(s => s.Done ? s.Rpe : null).ToArray(),
                session.Unit) { Counted = issue == null };
            return new Performance(source, sets, issue);
        }).ToArray();
    }

    private static Issue? CheckAttempt(EngineInput input, PlanGoal[] goals, WorkoutSession session,
        WorkoutEntry? entry, WorkoutSet[] sets, int firstVersion, BaselineChange? baseline)
    {
        var plan = session.Plan!;
        var goal = goals[0];
        var item = plan.Day.Items.First(i => i.Id == input.ItemId);
        var adjustment = plan.Adjustments?.FirstOrDefault(a => a.ItemId == input.ItemId);
        var original = item.Sets.Where(g => g.Kind == "work").ToArray();
        if (session.Unit != input.Unit) return new("conflict", "unit");
        if (plan.Deload) return new("hold", "deload");
        if (plan.Reference.Version < firstVersion || plan.Reference.Version > input.Plan.Reference.Version ||
            plan.WeightDeltaPct != input.Plan.WeightDeltaPct || item.ExerciseId != input.Exercise.Id)
            return new("conflict", "changed");
        if (baseline != null && plan.Reference.Version < baseline.Version)
        {
            // This one earlier snapshot has different original targets. Its server-issued
            // one-time adjustment and the exact approved revision must agree with the new goal.
            if (session.Id != baseline.SessionId || session.Revision != baseline.SessionRevision ||
                adjustment?.CardId != baseline.CardId || adjustment.Weight != baseline.Weight ||
                goal.Weight != baseline.Weight) return new("conflict", "sourceChanged");
            original = original.Select(g => g with { Weight = baseline.Weight }).ToArray();
        }
        if (!original.SequenceEqual(goals)) return new("conflict", "changed");
        if (entry == null) return new("insufficient", "incomplete");
        var snapshot = session.Snapshots.FirstOrDefault(s => s.EntryId == entry.Id);
        if (entry.ExerciseId != item.ExerciseId || snapshot == null || snapshot.ExerciseId != entry.ExerciseId ||
            snapshot.Version != input.Exercise.Version || snapshot.Load != input.Exercise.Load ||
            !snapshot.Equipment.Order(StringComparer.Ordinal)
                .SequenceEqual(input.Exercise.Equipment.Order(StringComparer.Ordinal)))
            return new("conflict", "changed");
        if (sets.Length < goals.Length || sets.Any(s => !s.Done)) return new("insufficient", "incomplete");
        if (!sets.All(RegularWork)) return new("unsupported", "unsupported");
        if (sets.Any(s => s.Reps == null || s.Weight == null)) return new("insufficient", "incomplete");
        if (!sets.Select(s => s.Id).SequenceEqual(goals.Select(g => g.Id))) return new("conflict", "changed");
        if (adjustment != null && adjustment.Weight != goal.Weight && sets.All(s => s.Weight == adjustment.Weight))
            return new("conflict", "oneTime");
        if (sets.Any(s => s.Weight != goal.Weight)) return new("conflict", "changed");
        var needsRir = goal.Rir != null || input.Options.Metric == "minRir";
        if (sets.Any(s => (needsRir && s.Rir == null) || (goal.Rpe != null && s.Rpe == null)))
            return new("insufficient", "effortMissing");
        // RIR and RPE are independent observations. Neither fills gaps in the other.
        if (sets.Any(s => s.Rir < goal.Rir || s.Rpe > goal.Rpe ||
            (goal.Rir == null && goal.Rpe == null && (s.Rir == 0 || s.Rpe == 10))))
            return new("hold", "effortLimit");
        if (sets.Any(s => s.Reps < goal.RepsMin)) return new("hold", "belowRange");
        if (sets.Any(s => s.Reps > goal.RepsMax)) return new("hold", "threshold");
        return null;
    }
}
