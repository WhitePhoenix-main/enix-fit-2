using EnixFit.Programs;

namespace EnixFit.Training;

internal static class WorkoutRules
{
    public static bool Allows(string status, string action) => (status, action) switch
    {
        ("active", "save" or "pause" or "finish" or "discard") => true,
        ("paused", "resume" or "finish" or "discard") => true,
        ("completed", "revise") => true,
        _ => false
    };

    public static bool ValidShape(WorkoutCommand command)
    {
        if (command.AdjustmentIds is { } cards && (command.Plan == null || cards.Length > 12 ||
            cards.Contains(Guid.Empty) || cards.Distinct().Count() != cards.Length))
            return false;
        if (command.Plan is { } plan &&
            (command.Action != "start" || command.RepeatedFrom != null || plan.ProgramId == Guid.Empty ||
                plan.SlotId == Guid.Empty || plan.Version < 1))
            return false;
        var data = command.Data;
        if (data?.Recovery is int recovery &&
            (command.Action is not ("finish" or "revise") || recovery is < 1 or > 5))
            return false;
        if (command.OperationId == Guid.Empty || command.SessionId == Guid.Empty ||
            command.BaseRevision < 0 || command.RepeatedFrom == Guid.Empty || command.RepeatedFrom == command.SessionId ||
            command.Action is not ("start" or "save" or "pause" or "resume" or "finish" or "discard" or "revise") ||
            command.Unit is not ("kg" or "lb") || !ValidZone(command.TimeZone) ||
            data == null || string.IsNullOrWhiteSpace(data.Title) || data.Title.Length > 100 ||
            data.Title.Any(char.IsControl) || !Text(data.Notes, 2000) ||
            data.Entries is not { Length: <= 50 } || data.RestLeftMs is < 0 or > 86_400_000)
            return false;

        var entries = new HashSet<Guid>();
        var sets = new HashSet<Guid>();
        var hasDone = false;
        foreach (var entry in data.Entries)
        {
            if (entry == null || entry.Id == Guid.Empty || entry.ExerciseId == Guid.Empty || !entries.Add(entry.Id) ||
                entry.Group is < 0 or > 50 || !Text(entry.Notes, 600) || entry.Sets is not { Length: <= 50 })
                return false;
            foreach (var set in entry.Sets)
            {
                if (set == null || set.Id == Guid.Empty || !sets.Add(set.Id) || sets.Count > 300 ||
                    (set.Skipped == true && (set.Done || command.Action == "start")) ||
                    !Text(set.Notes, 400) || set.Kind is not ("warmup" or "work") ||
                    set.Role is not ("normal" or "top" or "backoff") || set.Side is not ("both" or "left" or "right") ||
                    set.Structure is not ("regular" or "drop" or "restPause" or "myo") ||
                    !HalfStep(set.Rir, 0) || !HalfStep(set.Rpe, 1) || set.Segments is not { Length: <= 12 })
                    return false;
                hasDone |= set.Done;
            }
        }
        return command.Action switch
        {
            "start" => !hasDone && command.BaseRevision == 0,
            "finish" or "revise" => hasDone,
            _ => true
        };
    }

    public static bool MatchesPlan(WorkoutData data, PlanSnapshot plan)
    {
        var day = plan.Day;
        if (data.Title != day.Name || data.Notes != "" || data.RestUntil != null || data.RestLeftMs != 0 ||
            data.Entries.Length != day.Items.Length) return false;
        foreach (var (entry, item) in data.Entries.Zip(day.Items))
        {
            if (entry.Id != item.Id || entry.ExerciseId != item.ExerciseId || entry.Group != item.Group ||
                entry.Notes != "" || entry.Sets.Length != item.Sets.Length) return false;
            var adjustment = plan.Adjustments?.SingleOrDefault(target => target.ItemId == item.Id);
            var work = 0;
            foreach (var (set, goal) in entry.Sets.Zip(item.Sets))
            {
                var weight = goal.Weight;
                var reps = goal.RepsMin;
                if (adjustment != null && goal.Kind == "work")
                {
                    if (work >= adjustment.Reps.Length) return false;
                    weight = adjustment.Weight;
                    reps = adjustment.Reps[work++];
                }
                if (set.Id != goal.Id || set.Kind != goal.Kind || set.Weight != weight ||
                    set.Reps != reps || set.Rir != null || set.Rpe != null || set.Done || set.Skipped == true ||
                    set.Structure != "regular" || set.Role != "normal" || set.Side != "both" ||
                    set.DurationSeconds != null || set.DistanceMeters != null || set.Amrap || set.Notes != "")
                    return false;
            }
            if (adjustment != null && work != adjustment.Reps.Length) return false;
        }
        return true;
    }

    public static bool ValidSet(WorkoutSet set, string load)
    {
        if (set.Structure == "regular")
        {
            return set.Segments.Length == 0 &&
                set.Reps is not (< 1 or > 9999) && set.DurationSeconds is not (< 1 or > 86400) &&
                (set.DistanceMeters == null || Exact(set.DistanceMeters.Value, 0.001m, 999999.999m)) &&
                (!set.Done || set.Reps != null || set.DurationSeconds != null || set.DistanceMeters != null) &&
                Weight(set.Weight, load, set.Done && set.Reps != null);
        }

        return set.Weight == null && set.Reps == null && set.DurationSeconds == null && set.DistanceMeters == null &&
            (!set.Done || set.Segments.Length >= 2) &&
            set.Segments.All(part => part != null && part.Reps is >= 1 and <= 9999 &&
                part.PauseSeconds is >= 0 and <= 3600 && Weight(part.Weight, load, set.Done));
    }

    private static bool ValidZone(string id) =>
        id is { Length: > 0 and <= 128 } && (id == "UTC" ||
            (id.Contains('/') && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) && zone.HasIanaId));

    private static bool Text(string value, int length) => value != null && value.Length <= length &&
        !value.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    private static bool HalfStep(decimal? value, decimal min) =>
        value == null || (value >= min && value <= 10 && value % 0.5m == 0);

    private static bool Exact(decimal value, decimal min, decimal max) =>
        value >= min && value <= max && decimal.Round(value, 3) == value;

    private static bool Weight(decimal? weight, string load, bool required) =>
        load == "bodyweight" ? weight == null : weight == null ? !required : Exact(weight.Value, 0, 99999.999m);
}
