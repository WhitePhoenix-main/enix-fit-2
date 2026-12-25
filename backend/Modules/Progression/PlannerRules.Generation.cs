using System.Numerics;
using EnixFit.Exercises;
using EnixFit.Programs;

namespace EnixFit.Progression;

public sealed partial class PlannerRules
{
    private int SetCount => request.Experience == "new" ? 2 : 3;
    private int Rest => request.Goal == "strength" ? 120 : 90;
    private int RepsMin => request.Goal == "strength" ? 5 : 8;
    private int RepsMax => request.Goal == "strength" ? 8 : 12;

    // At most three requested muscles. Keep the cheapest cover for every mask AND size,
    // so using two existing items never hides a one-slot solution for the same muscles.
    private Exercise[] Cover(int slots, HashSet<Guid> present)
    {
        int limit = Math.Min(slots, request.Priorities.Length);
        if (limit == 0) return [];
        int Changes(Exercise[] choices) => choices.Count(e => !present.Contains(e.Id));
        var covers = new Dictionary<(int Mask, int Size), Exercise[]> { [(0, 0)] = [] };
        foreach (var exercise in eligible.OrderByDescending(e => preferred.Contains(e.Id))
            .ThenByDescending(Familiarity).ThenBy(DeferPullUp).ThenBy(e => e.Id))
        {
            int mask = 0;
            for (int i = 0; i < request.Priorities.Length; i++)
                if (exercise.Primary.Contains(request.Priorities[i])) mask |= 1 << i;
            if (mask == 0) continue;
            foreach (var (key, chosen) in covers.ToArray())
            {
                if (key.Size == limit || (mask | key.Mask) == key.Mask) continue;
                var next = (mask | key.Mask, key.Size + 1);
                Exercise[] candidate = [.. chosen, exercise];
                if (!covers.TryGetValue(next, out var other) || Changes(candidate) < Changes(other))
                    covers[next] = candidate;
            }
        }
        return covers.OrderByDescending(pair => BitOperations.PopCount((uint)pair.Key.Mask))
            .ThenBy(pair => Changes(pair.Value)).ThenBy(pair => pair.Key.Size)
            .ThenBy(pair => pair.Key.Mask).First().Value;
    }

    private PlanItem Template(Guid parent, Exercise exercise, int group)
    {
        var id = StableId("item", parent, exercise: exercise.Id);
        var goals = Enumerable.Range(1, SetCount).Select(n => new PlanGoal(StableId("goal", id, n),
            "work", null, RepsMin, RepsMax, null, null)).ToArray();
        return new(id, exercise.Id, null, "manual", group, Rest, goals);
    }

    private ProgramPlan Generate(Guid owner)
    {
        int cap = request.Experience switch { "new" => 3, "regular" => 4, _ => 5 };
        if (request.Frequency >= 4) cap--;
        int capacity = Math.Min(cap, (Budget - SetupSeconds) / Cost(SetCount, Rest));
        var days = Enumerable.Range(0, request.CycleDays).Select(_ => new List<Exercise>()).ToArray();
        var visits = new Dictionary<Guid, int>();
        var required = Cover(capacity * days.Length, []);
        var cycleMovements = required.Select(e => e.Movement).ToHashSet();
        for (int i = 0; i < required.Length; i++)
        {
            days[i % days.Length].Add(required[i]);
            visits[required[i].Id] = 1;
        }
        foreach (var day in days)
        {
            var movements = day.Select(e => e.Movement).ToHashSet();
            while (day.Count < capacity)
            {
                var pick = eligible.Where(e => !day.Contains(e) &&
                        (!movements.Contains(e.Movement) || preferred.Contains(e.Id) && !visits.ContainsKey(e.Id)))
                    .OrderByDescending(e => preferred.Contains(e.Id) && !visits.ContainsKey(e.Id))
                    .ThenByDescending(e => !movements.Contains(e.Movement))
                    .ThenByDescending(e => CoverageGain(e, cycleMovements))
                    .ThenByDescending(e => preferred.Contains(e.Id))
                    .ThenBy(DeferPullUp)
                    .ThenBy(e => visits.GetValueOrDefault(e.Id))
                    .ThenByDescending(Familiarity).ThenBy(e => e.Id).FirstOrDefault();
                if (pick == null) break;
                day.Add(pick);
                movements.Add(pick.Movement);
                cycleMovements.Add(pick.Movement);
                visits[pick.Id] = visits.GetValueOrDefault(pick.Id) + 1;
            }
        }

        bool ru = request.Locale == "ru";
        bool fixedDays = request.Mode == "fixed";
        var weekdays = request.Weekdays.Order().ToArray();
        var blockId = StableId("block", owner, request.StartOn.DayNumber);
        var planDays = days.Select((day, i) =>
        {
            var id = StableId("day", blockId, i);
            var name = FormattableString.Invariant($"{(ru ? "День" : "Day")} {i + 1}");
            return new PlanDay(id, name, fixedDays ? weekdays[i] : null,
                day.Select(e => Template(id, e, 0)).ToArray());
        }).ToArray();
        var block = new PlanBlock(blockId, ru ? "Блок 1" : "Block 1", [.. request.Priorities],
            Enumerable.Repeat(new PlanWeek(0, false), fixedDays ? 4 : 1).ToArray(), planDays);
        var title = request.Goal == "strength" ? (ru ? "Сила" : "Strength") : (ru ? "Гипертрофия" : "Hypertrophy");
        return new(title, request.Mode, request.StartOn, request.TimeZone, request.Unit, [block]);
    }
}
