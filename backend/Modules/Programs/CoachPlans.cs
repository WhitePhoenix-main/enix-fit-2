using System.Data.Common;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

internal sealed class CoachPlans(ProgramStore db, IPlanPreview programs, IGymEvidence exercises,
    IExerciseLookup lookup) : ICoachPlans
{
    private Guid ownerId;
    private bool canWrite;

    public async Task JoinAsync(DbTransaction tx, Guid owner, bool write, CancellationToken token)
    {
        await programs.JoinAsync(tx, owner, write, token);
        if (write) await exercises.JoinAsync(tx, token);
        ownerId = owner;
        canWrite = write;
    }

    private void RequireScope(Guid owner, bool write)
    {
        if (owner == Guid.Empty || ownerId != owner || db.Database.CurrentTransaction == null || write && !canWrite)
            throw new ProgramFault(404, "not_found");
    }

    public async Task<CoachSlot[]> UpcomingAsync(Guid owner, CoachPlanScope[] plans, DateTimeOffset now,
        CancellationToken token)
    {
        RequireScope(owner, false);
        if (plans.Length == 0) return [];
        var copies = plans.ToDictionary(p => p.ProgramId);
        var ids = copies.Keys.ToArray();
        var current = await db.Current(owner).AsNoTracking().Where(p => ids.Contains(p.Row.Id))
            .ToArrayAsync(token);
        var result = new List<CoachSlot>();
        foreach (var loaded in current)
        {
            var row = loaded.Row;
            var scope = copies[row.Id];
            // Even the names in a newer personal publication are private.
            if (row.Version != scope.ManagedVersion) continue;
            var plan = loaded.Version.ReadPlan();
            foreach (var slot in ProgramSchedule.View(row, plan, now).Slots.Where(s => s.Status == "pending"))
            {
                var day = ProgramSchedule.Snapshot(row, plan, slot).Day;
                result.Add(new(scope.AssignmentId, slot.Id, slot.Ordinal, row.Revision, day));
            }
        }
        // A client may move dates. Do not return their calendar order or dates to the coach.
        return result.OrderBy(p => p.AssignmentId).ThenBy(p => p.Ordinal).ToArray();
    }

    public async Task<PlanGoal> CheckAsync(Guid owner, CoachPlanScope scope, CoachEdit edit, DateTimeOffset now,
        CancellationToken token) => (await ResolveAsync(owner, scope, edit, now, token)).Previous;

    public async Task<int> ApproveAsync(Guid owner, CoachPlanScope scope, CoachEdit edit, PlanGoal previous,
        DateTimeOffset now, CancellationToken token)
    {
        var target = await ResolveAsync(owner, scope, edit, now, token);
        if (previous != target.Previous) throw Stale();
        var current = target.Current;
        var row = current.Row;
        var slots = row.ReadSlots();
        int index = Array.FindIndex(slots, slot => slot.Id == edit.SlotId);
        slots[index] = slots[index] with { CoachDay = Replace(target.Day, previous, edit) };
        row.WriteSlots(slots);
        // The base and other slots stay intact. A new version invalidates old launch references
        // and progression decisions. Coaching commits this update with the approval receipt.
        row.Revision++;
        row.Version++;
        db.Versions.Add(new ProgramVersion
        {
            OwnerId = owner,
            ProgramId = row.Id,
            Number = row.Version,
            Plan = current.Version.Plan
        });
        await db.SaveChangesAsync(token);
        return row.Version;
    }

    private sealed record Target(CurrentProgram Current, PlanDay Day, PlanGoal Previous);

    private async Task<Target> ResolveAsync(Guid owner, CoachPlanScope scope, CoachEdit edit, DateTimeOffset now,
        CancellationToken token)
    {
        RequireScope(owner, true);
        var current = await db.Current(owner).SingleOrDefaultAsync(p => p.Row.Id == scope.ProgramId &&
            p.Row.Version == scope.ManagedVersion && p.Row.Revision == edit.ProgramRevision, token) ?? throw Stale();
        var plan = current.Version.ReadPlan();
        var slot = ProgramSchedule.View(current.Row, plan, now).Slots.SingleOrDefault(
            s => s.Id == edit.SlotId && s.Status == "pending") ?? throw Stale();
        var day = ProgramSchedule.Snapshot(current.Row, plan, slot).Day;
        var item = day.Items.SingleOrDefault(i => i.Sets.Any(g => g.Id == edit.GoalId)) ?? throw Stale();
        var previous = item.Sets.Single(g => g.Id == edit.GoalId);
        var allowed = await lookup.ForOwnerAsync(owner, [item.ExerciseId], token);
        if (!allowed.TryGetValue(item.ExerciseId, out var movement) || movement.Custom) throw Stale();
        Validate(previous, edit, movement.Load);
        return new(current, day, previous);
    }

    internal static void Validate(PlanGoal previous, CoachEdit edit, string load)
    {
        if (previous.Id != edit.GoalId) throw Stale();
        if (edit.RepsMin < 1 || edit.RepsMax > 999 || edit.RepsMax < edit.RepsMin ||
            edit.Weight.HasValue != previous.Weight.HasValue ||
            edit.Weight is { } weight && (load == "bodyweight" || weight is < 0 or > 49999.999m ||
                decimal.Round(weight, 3) != weight) ||
            edit.Weight == previous.Weight && edit.RepsMin == previous.RepsMin && edit.RepsMax == previous.RepsMax)
            throw new ProgramFault(400, "invalid_request");
    }

    internal static PlanDay Replace(PlanDay day, PlanGoal previous, CoachEdit edit)
    {
        var next = previous with { Weight = edit.Weight, RepsMin = edit.RepsMin, RepsMax = edit.RepsMax };
        return day with
        {
            Items = day.Items.Select(item => item with
            {
                Sets = item.Sets.Select(goal => goal.Id == edit.GoalId ? next : goal).ToArray()
            }).ToArray()
        };
    }

    private static ProgramFault Stale() => new(409, "stale_proposal");
}
