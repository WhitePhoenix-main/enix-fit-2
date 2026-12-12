using EnixFit.Exercises;

namespace EnixFit.Programs;

public static class ProgramRules
{
    public static bool RequiresPro(string strategy) => strategy is not ("manual" or "linear" or "double");

    // Apply after shape validation, only when authoring a new plan or version.
    internal static bool RequiresPro(ProgramPlan plan) =>
        plan.Blocks.Length != 1 ||
        plan.Blocks[0].Weeks.Any(week => week.Deload || week.WeightDeltaPct != 0) ||
        plan.Blocks[0].Days.Any(day => day.Items.Any(item => RequiresPro(item.Strategy)));

    private static bool ValidName(string name) =>
        !string.IsNullOrWhiteSpace(name) && name.Length <= 64 && !name.Any(char.IsControl);

    private static bool ValidDate(DateOnly date) =>
        date >= new DateOnly(1970, 1, 1) && date <= new DateOnly(9998, 1, 1);

    private static bool Effort(decimal? value, decimal min) =>
        value == null || value >= min && value <= 10 && value % 0.5m == 0;

    internal static bool ValidCommand(ProgramCommand command)
    {
        if (command.OperationId == Guid.Empty || command.ProgramId == Guid.Empty || command.SlotId == Guid.Empty ||
            (command.ProgramId == null ? command.BaseRevision != 0 : command.BaseRevision < 1))
            return false;
        if (command.Action == "publish")
            return command.SlotId == null && command.Date == null && command.Plan != null && ValidPlan(command.Plan);
        if (command.ProgramId == null || command.Plan != null) return false;
        return command.Action switch
        {
            "copy" => command.SlotId == null && command.Date == null,
            "move" => command.SlotId != null && command.Date is { } date && ValidDate(date),
            "skip" => command.SlotId != null && command.Date == null,
            _ => false
        };
    }

    public static bool ValidCalendar(string mode, DateOnly startOn, string timeZone, string unit) =>
        mode is "floating" or "fixed" && unit is "kg" or "lb" && ValidDate(startOn) &&
        timeZone is { Length: > 0 and <= 128 } &&
        (timeZone == "UTC" || timeZone.Contains('/') &&
            TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var zone) && zone.HasIanaId);

    public static bool ValidPlan(ProgramPlan plan)
    {
        if (!ValidName(plan.Name) || !ValidCalendar(plan.Mode, plan.StartOn, plan.TimeZone, plan.Unit) ||
            plan.Blocks is not { Length: >= 1 and <= 6 })
            return false;

        var ids = new HashSet<Guid> { Guid.Empty };
        foreach (var block in plan.Blocks)
        {
            if (block == null || !ids.Add(block.Id) || !ValidName(block.Name) ||
                block.Priorities is not { Length: <= 3 } || !block.Priorities.All(MuscleKeys.Contains) ||
                block.Priorities.Distinct().Count() != block.Priorities.Length ||
                block.Weeks is not { Length: >= 1 and <= 12 } ||
                block.Weeks.Any(week => week == null || week.WeightDeltaPct is < -100 or > 100) ||
                block.Days is not { Length: >= 1 and <= 7 })
                return false;
            var weekdays = new HashSet<int>();
            foreach (var day in block.Days)
            {
                if (day == null || !ids.Add(day.Id) || !ValidName(day.Name) ||
                    day.Items is not { Length: >= 1 and <= 12 } ||
                    (plan.Mode == "floating" ? day.Weekday != null :
                        day.Weekday is not (>= 1 and <= 7) || !weekdays.Add(day.Weekday.Value)))
                    return false;
                if (!day.Items.All(item => ValidItem(item, ids))) return false;
            }
        }
        return true;
    }

    private static bool ValidItem(PlanItem item, HashSet<Guid> ids)
    {
        if (item == null || !ids.Add(item.Id) || item.ExerciseId == Guid.Empty ||
            item.AlternativeId == Guid.Empty || item.AlternativeId == item.ExerciseId ||
            item.Strategy is not ("manual" or "linear" or "double" or "percentage" or "effort" or "total" or "custom") ||
            item.Group is < 0 or > 12 || item.RestSeconds is < 0 or > 3600 ||
            item.Sets is not { Length: >= 1 and <= 12 })
            return false;
        return item.Sets.All(goal => goal != null && ids.Add(goal.Id) && goal.Kind is "warmup" or "work" &&
            goal.RepsMin >= 1 && goal.RepsMax <= 999 && goal.RepsMin <= goal.RepsMax &&
            Effort(goal.Rir, 0) && Effort(goal.Rpe, 1) &&
            (goal.Weight is not { } weight ||
                weight is >= 0 and <= 49999.999m && decimal.Round(weight, 3) == weight));
    }

    internal static async Task<PlanExerciseName[]> CheckExercisesAsync(IExerciseLookup lookup, Guid owner,
        PlanItem[] items, CancellationToken token)
    {
        var ids = items.Select(item => item.ExerciseId)
            .Concat(items.Where(item => item.AlternativeId.HasValue).Select(item => item.AlternativeId!.Value))
            .Distinct().ToArray();
        var available = await lookup.ForOwnerAsync(owner, ids, token);
        if (ids.Any(id => !available.ContainsKey(id))) throw new ProgramFault(404, "not_found");
        if (items.Any(item => available[item.ExerciseId].Load == "bodyweight" &&
            item.Sets.Any(goal => goal.Weight != null)))
            throw new ProgramFault(400, "invalid_goal");
        return ids.Select(id => new PlanExerciseName(id, available[id].Ru.Name, available[id].En.Name)).ToArray();
    }

    internal static ProgramPlan Copy(ProgramPlan source, DateOnly today) => source with
    {
        StartOn = source.Mode == "fixed" && source.StartOn < today ? today : source.StartOn,
        Blocks = source.Blocks.Select(block => block with
        {
            Id = Guid.NewGuid(),
            Days = block.Days.Select(day => day with
            {
                Id = Guid.NewGuid(),
                Items = day.Items.Select(item => item with
                {
                    Id = Guid.NewGuid(),
                    Sets = item.Sets.Select(goal => goal with { Id = Guid.NewGuid() }).ToArray()
                }).ToArray()
            }).ToArray()
        }).ToArray()
    };
}
