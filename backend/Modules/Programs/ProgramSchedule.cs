namespace EnixFit.Programs;

internal static class ProgramSchedule
{
    internal static DateOnly Today(ProgramPlan plan, DateTimeOffset instant) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant,
            TimeZoneInfo.FindSystemTimeZoneById(plan.TimeZone)).DateTime);

    private static int Offset(DateOnly start, int weekday) =>
        (weekday - ((int)start.DayOfWeek == 0 ? 7 : (int)start.DayOfWeek) + 7) % 7;

    public static PlanSlot[] Generate(ProgramPlan plan, int firstOrdinal)
    {
        var result = new List<PlanSlot>();
        var start = plan.StartOn;
        foreach (var block in plan.Blocks)
        {
            var days = plan.Mode == "fixed"
                ? block.Days.OrderBy(day => Offset(start, day.Weekday!.Value)).ToArray()
                : block.Days;
            for (var week = 1; week <= block.Weeks.Length; week++)
            {
                foreach (var day in days)
                {
                    DateOnly? date = day.Weekday is { } weekday ? start.AddDays(Offset(start, weekday)) : null;
                    result.Add(new(Guid.NewGuid(), firstOrdinal + result.Count, block.Id, day.Id, week, date, date,
                        "pending", null));
                }
                start = start.AddDays(7);
            }
        }
        return result.ToArray();
    }

    // Overdue entries are projected as skipped, not permanently rewritten on GET.
    // This lets a previously recorded offline start arrive after midnight.
    public static ProgramView View(ProgramRow row, ProgramPlan plan, DateTimeOffset instant)
    {
        var today = Today(plan, instant);
        var slots = row.ReadSlots().Select(slot => slot.Status == "pending" && slot.Date < today
                ? slot with { Status = "skipped" }
                : slot)
            .OrderBy(slot => slot.Date).ThenBy(slot => slot.Ordinal).ToArray();
        var next = slots.FirstOrDefault(slot => slot.Status == "started") ??
            slots.FirstOrDefault(slot => slot.Status == "pending");
        return new(row.Id, row.Revision, row.Version, plan, next, slots);
    }

    public static PlanSlot[] Publish(ProgramRow row, ProgramPlan? old, ProgramPlan plan, DateTimeOffset now)
    {
        if (old == null) return Generate(plan, 1);
        var previous = row.ReadSlots();
        var today = Today(old, now);
        bool Locked(PlanSlot slot) =>
            slot.Status != "pending" || slot.OriginalDate != slot.Date || slot.Date < today;

        var existing = previous.ToDictionary(s => (s.BlockId, s.DayId, s.Week));
        var slots = Generate(plan, previous.Min(s => s.Ordinal));
        for (var i = 0; i < slots.Length; i++)
        {
            var slot = slots[i];
            if (!existing.Remove((slot.BlockId, slot.DayId, slot.Week), out var prior)) continue;
            if (Locked(prior))
            {
                if (prior.OriginalDate != slot.OriginalDate || old.TimeZone != plan.TimeZone)
                    throw new ProgramFault(409, "protected_slot");
                // A manual publication takes ownership of all remaining goals, even when
                // a prior date move has locked a slot's calendar position.
                slots[i] = prior with
                {
                    Ordinal = slot.Ordinal,
                    CoachDay = prior.Status == "pending" ? null : prior.CoachDay,
                    ResetCoachOnDiscard = prior.Status == "started" && prior.CoachDay != null
                };
            }
            else slots[i] = slot with { Id = prior.Id };
        }
        if (existing.Values.Any(Locked)) throw new ProgramFault(409, "protected_slot");
        if (slots.Where(s => s.Date.HasValue && s.Status != "skipped").GroupBy(s => s.Date).Any(g => g.Count() > 1))
            throw new ProgramFault(409, "date_occupied");
        return slots;
    }

    public static void Change(ProgramStore db, ProgramRow row, ProgramPlan plan, ProgramCommand command,
        DateTimeOffset now)
    {
        var slots = row.ReadSlots();
        var index = Array.FindIndex(slots, slot => slot.Id == command.SlotId);
        if (index < 0) throw new ProgramFault(404, "not_found");
        var slot = slots[index];
        var today = Today(plan, now);
        if (slot.Status != "pending" || slot.Date < today ||
            plan.Mode == "floating" && View(row, plan, now).Next?.Id != slot.Id)
            throw new ProgramFault(409, "slot_changed");
        if (command.Action == "move")
        {
            if (plan.Mode != "fixed" || command.Date < today || command.Date < plan.StartOn ||
                command.Date == slot.Date) throw new ProgramFault(400, "invalid_date");
            if (slots.Any(item => item.Date == command.Date && item.Status != "skipped"))
                throw new ProgramFault(409, "date_occupied");
            slots[index] = slot with { Date = command.Date };
        }
        else slots[index] = slot with { Status = "skipped" };
        Store(db, row, plan, slots);
    }

    public static void Store(ProgramStore db, ProgramRow row, ProgramPlan plan, PlanSlot[] slots)
    {
        row.WriteSlots(slots);
        if (plan.Mode != "floating" || !slots.All(s => s.Status is "done" or "skipped")) return;
        db.Cycles.Add(new ProgramCycle
        {
            OwnerId = row.OwnerId,
            ProgramId = row.Id,
            FirstOrdinal = slots.Min(s => s.Ordinal),
            Version = row.Version,
            Slots = row.Slots
        });
        row.WriteSlots(Generate(plan, slots.Max(s => s.Ordinal) + 1));
    }

    internal static PlanSnapshot Snapshot(ProgramRow row, ProgramPlan plan, PlanSlot slot)
    {
        var block = plan.Blocks.Single(b => b.Id == slot.BlockId);
        var week = block.Weeks[slot.Week - 1];
        // A confirmed exception already includes this occurrence's weekly weight adjustment.
        var day = slot.CoachDay ?? Targets(block.Days.Single(d => d.Id == slot.DayId), week);
        return new(new(row.Id, row.Version, slot.Id), plan.Name, block.Name, slot.Week, day,
            week.Deload, week.WeightDeltaPct);
    }

    public static PlanDay Targets(PlanDay day, PlanWeek week) => day with
    {
        Items = day.Items.Select(item => item with
        {
            Sets = item.Sets.Select(goal => goal with
            {
                Weight = goal.Weight is { } weight
                    ? decimal.Round(weight * (100 + week.WeightDeltaPct) / 100, 3, MidpointRounding.AwayFromZero)
                    : null
            }).ToArray()
        }).ToArray()
    };
}
