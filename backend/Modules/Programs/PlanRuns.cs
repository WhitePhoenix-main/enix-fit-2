using System.Data.Common;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

public interface IPlanRuns
{
    Task<PlanSnapshot> StartAsync(DbTransaction transaction, Guid owner, Guid sessionId, PlanReference reference,
        DateTimeOffset occurredAt, string unit, string timeZone, CancellationToken token);
    Task CloseAsync(DbTransaction transaction, Guid owner, Guid sessionId, PlanReference reference,
        bool completed, CancellationToken token);
}

internal sealed class PlanRuns(ProgramStore db, IExerciseLookup lookup) : IPlanRuns
{
    private async Task<CurrentProgram> JoinAsync(DbTransaction transaction, Guid owner, PlanReference reference,
        CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        await db.LockAsync(owner, token);
        return await db.Current(owner).SingleOrDefaultAsync(p => p.Row.Id == reference.ProgramId, token)
            ?? throw new ProgramFault(404, "not_found");
    }

    public async Task<PlanSnapshot> StartAsync(DbTransaction transaction, Guid owner, Guid sessionId,
        PlanReference reference, DateTimeOffset occurredAt, string unit, string timeZone, CancellationToken token)
    {
        var current = await JoinAsync(transaction, owner, reference, token);
        var row = current.Row;
        var plan = current.Version.ReadPlan();
        if (reference.Version != row.Version) throw new ProgramFault(409, "plan_changed");
        if (unit != plan.Unit || timeZone != plan.TimeZone) throw new ProgramFault(400, "invalid_plan");
        var next = ProgramSchedule.View(row, plan, occurredAt).Next;
        if (next == null || next.Id != reference.SlotId || next.Status != "pending")
            throw new ProgramFault(409, "slot_changed");
        var block = plan.Blocks.Single(b => b.Id == next.BlockId);
        var week = block.Weeks[next.Week - 1];
        var day = ProgramSchedule.Targets(block.Days.Single(d => d.Id == next.DayId), week);
        var names = await ProgramRules.CheckExercisesAsync(lookup, owner, day.Items, token);
        row.WriteSlots(row.ReadSlots().Select(slot => slot.Id == next.Id
            ? slot with { Status = "started", SessionId = sessionId } : slot).ToArray());
        row.Revision++;
        await db.SaveChangesAsync(token);
        return new(reference, plan.Name, block.Name, next.Week, day, week.Deload, week.WeightDeltaPct, names);
    }

    public async Task CloseAsync(DbTransaction transaction, Guid owner, Guid sessionId, PlanReference reference,
        bool completed, CancellationToken token)
    {
        var current = await JoinAsync(transaction, owner, reference, token);
        // A new publication may replace future goals while this session is open.
        // The reservation itself is tied to the same slot and session across versions.
        var slots = current.Row.ReadSlots();
        var index = Array.FindIndex(slots, slot => slot.Id == reference.SlotId && slot.SessionId == sessionId &&
            slot.Status == "started");
        if (index < 0) throw new ProgramFault(409, "slot_changed");
        slots[index] = slots[index] with
        {
            Status = completed ? "done" : "pending",
            SessionId = completed ? sessionId : null
        };
        ProgramSchedule.Store(db, current.Row, current.Version.ReadPlan(), slots);
        current.Row.Revision++;
        await db.SaveChangesAsync(token);
    }
}
