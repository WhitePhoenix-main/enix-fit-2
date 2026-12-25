using System.Security.Cryptography;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;

namespace EnixFit.Progression;

public sealed partial class PlannerRules
{
    // At most one proposal for a position. Even a replacement that needs trimming is
    // represented by a single before/after pair, never by order-dependent operations.
    private sealed class Position(Guid blockId, Guid dayId, PlanItem item, string? problem)
    {
        public Guid BlockId { get; } = blockId;
        public Guid DayId { get; } = dayId;
        public PlanItem Before { get; } = item;
        public PlanItem After { get; set; } = item;
        public string? Problem { get; } = problem;
        public string? Reason { get; set; }

        public PlannerPatch Patch(ProgramView program)
        {
            var hash = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
                new { Version, program.Id, program.Revision, BlockId, DayId, Reason, Before, After }));
            return new(Convert.ToHexStringLower(hash), Reason!, BlockId, DayId, Before, After,
                Cost(After) - Cost(Before));
        }
    }

    private PlannerPatch[] Propose(ProgramView program)
    {
        var positions = new List<Position>();
        foreach (var block in program.Plan.Blocks)
        {
            foreach (var day in block.Days)
            {
                var seen = new HashSet<Guid>();
                foreach (var item in day.Items)
                {
                    var issue = Problem(item.ExerciseId) ?? (seen.Add(item.ExerciseId) ? null : "duplicate");
                    positions.Add(new(block.Id, day.Id, item, issue));
                }
            }
        }
        ReservePriorities(positions);
        foreach (var group in positions.GroupBy(p => p.DayId))
        {
            var day = group.ToArray();
            RepairMovements(day);
            FitBudget(day);
            SuggestTargets(day);
        }
        return positions.Where(p => p.Reason != null).Select(p => p.Patch(program)).ToArray();
    }

    private void ReservePriorities(List<Position> positions)
    {
        var placed = positions.Where(p => p.Problem == null).DistinctBy(p => p.Before.ExerciseId)
            .ToDictionary(p => p.Before.ExerciseId);
        var cover = Cover(positions.Count, placed.Keys.ToHashSet());
        var missing = cover.Where(e => !placed.ContainsKey(e.Id)).ToArray();
        if (missing.Length == 0) return;
        var retained = cover.Where(e => placed.ContainsKey(e.Id)).Select(e => placed[e.Id]).ToHashSet();
        // For each major pattern, reserve one representative until there is
        // no room left in broken, accessory or repeated positions.
        var representatives = positions.Where(p => p.Problem == null)
            .GroupBy(p => Pattern(byId[p.Before.ExerciseId].Movement)).Where(group => group.Key != null)
            .Select(group => group.OrderByDescending(retained.Contains)
                .ThenByDescending(p => preferred.Contains(p.Before.ExerciseId)).First()).ToHashSet();
        var replaceable = positions.Where(p => !retained.Contains(p))
            .OrderByDescending(p => p.Problem != null)
            .ThenBy(p => preferred.Contains(p.Before.ExerciseId))
            .ThenBy(representatives.Contains)
            .ThenBy(p => byId.TryGetValue(p.Before.ExerciseId, out var e) && Pattern(e.Movement) != null).ToArray();
        int next = 0;
        foreach (var exercise in missing)
        {
            var position = replaceable[next++];
            position.After = Template(position.Before.Id, exercise, position.Before.Group);
            position.Reason = position.Problem ?? "priority";
        }
    }

    private void RepairMovements(Position[] day)
    {
        // Existing valid positions are reserved even when they occur after a broken item.
        var used = day.Select(p => p.After.ExerciseId).ToHashSet();
        var movements = used.Where(id => Problem(id) == null).Select(id => byId[id].Movement).ToHashSet();
        foreach (var position in day.Where(p => p.Reason == null))
        {
            var item = position.Before;
            if (position.Problem != null)
            {
                var previous = byId.GetValueOrDefault(item.ExerciseId);
                var replacement = eligible.Where(e => !used.Contains(e.Id))
                    .OrderByDescending(e => e.Id == item.AlternativeId)
                    .ThenByDescending(e => e.Movement == previous?.Movement)
                    .ThenByDescending(e => previous != null && e.Primary.Intersect(previous.Primary).Any())
                    .ThenByDescending(e => preferred.Contains(e.Id))
                    .ThenByDescending(e => CoverageGain(e, movements))
                    .ThenByDescending(e => !movements.Contains(e.Movement))
                    .ThenByDescending(Familiarity).ThenBy(DeferPullUp).ThenBy(e => e.Id).FirstOrDefault();
                if (replacement == null) continue;
                position.After = Template(item.Id, replacement, item.Group);
                position.Reason = position.Problem;
                used.Add(replacement.Id);
                movements.Add(replacement.Movement);
            }
            else if (item.AlternativeId is { } alt && Problem(alt) != null)
            {
                position.After = item with { AlternativeId = null };
                position.Reason = "alternative";
            }
        }
    }

    private void FitBudget(Position[] day)
    {
        var excess = SetupSeconds + day.Sum(p => Cost(p.After)) - Budget;
        foreach (var position in day.Reverse().OrderBy(p => p.Reason != null))
        {
            if (excess <= 0) break;
            var item = position.After;
            int removable = item.Sets.Count(s => s.Kind == "work") - 1;
            if (removable <= 0) continue;
            var sets = item.Sets.ToList();
            while (excess > 0 && removable-- > 0)
            {
                sets.RemoveAt(sets.FindLastIndex(s => s.Kind == "work"));
                excess -= 45 + item.RestSeconds;
            }
            position.After = item with { Sets = sets.ToArray() };
            position.Reason ??= "time";
        }
    }

    private void SuggestTargets(Position[] day)
    {
        // A longer rest may not require the user to accept a separate shortening patch.
        int free = Budget - SetupSeconds - day.Sum(p => Math.Max(Cost(p.Before), Cost(p.After)));
        foreach (var position in day.Where(p => p.Reason == null && p.Problem == null))
        {
            var item = position.Before;
            if (!item.Sets.Any(s => s.Kind == "work")) continue;
            int delta = Cost(item.Sets.Length, Rest) - Cost(item);
            int rest = delta <= 0 || delta <= free ? Rest : item.RestSeconds;
            var goals = item.Sets.Select(s => s.Kind == "work"
                ? s with { RepsMin = RepsMin, RepsMax = RepsMax }
                : s).ToArray();
            if (rest == item.RestSeconds && goals.SequenceEqual(item.Sets)) continue;
            position.After = item with { RestSeconds = rest, Sets = goals };
            position.Reason = "targets";
            if (rest != item.RestSeconds && delta > 0) free -= delta;
        }
    }

    private static ProgramPlan Apply(ProgramPlan plan, PlannerPatch[] patches, HashSet<string> selected)
    {
        if (selected.Count == 0) return plan;
        var changes = patches.Where(p => selected.Contains(p.Id)).ToDictionary(p => p.Before.Id, p => p.After);
        return plan with
        {
            Blocks = plan.Blocks.Select(block => block with
            {
                Days = block.Days.Select(day => day with
                {
                    Items = day.Items.Select(item => changes.GetValueOrDefault(item.Id, item)).ToArray()
                }).ToArray()
            }).ToArray()
        };
    }
}
