using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Programs;

public sealed record PendingPlan(string Unit, PlanSnapshot? Snapshot, ProgramView? Personal = null,
    bool RequiresPro = false);

public interface IPlanPreview
{
    Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token);
    Task<ProgramView?> ForOwnerAsync(Guid owner, Guid programId, DateTimeOffset instant, CancellationToken token);
    Task<IReadOnlyDictionary<Guid, PendingPlan>> ReadAsync(Guid owner, Guid[] programs,
        DateTimeOffset instant, CancellationToken token, bool includePersonal = false);
}

internal sealed class PlanPreview(ProgramStore db, IAssignedVersions assignments) : IPlanPreview
{
    public async Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        if (write) await db.LockAsync(owner, token);
    }

    public async Task<ProgramView?> ForOwnerAsync(Guid owner, Guid programId, DateTimeOffset instant,
        CancellationToken token)
    {
        var current = await db.Current(owner).AsNoTracking().SingleOrDefaultAsync(p => p.Row.Id == programId, token);
        return current == null ? null : ProgramSchedule.View(current.Row, current.Version.ReadPlan(), instant);
    }

    public async Task<IReadOnlyDictionary<Guid, PendingPlan>> ReadAsync(Guid owner, Guid[] programs,
        DateTimeOffset instant, CancellationToken token, bool includePersonal = false)
    {
        var current = await db.Current(owner).AsNoTracking().Where(p => programs.Contains(p.Row.Id))
            .ToArrayAsync(token);
        var assigned = includePersonal
            ? await assignments.ForClientAsync(db.Database.CurrentTransaction!.GetDbTransaction(), owner, programs, token)
            : null;
        return current.ToDictionary(p => p.Row.Id, p =>
        {
            var plan = p.Version.ReadPlan();
            var view = ProgramSchedule.View(p.Row, plan, instant);
            var next = view.Next;
            var personal = assigned != null && (!assigned.TryGetValue(view.Id, out var managed) ||
                managed < view.Version) && next is { Status: "pending" } &&
                !view.Slots.Any(slot => slot is { Status: "pending", CoachDay: not null });
            return new PendingPlan(plan.Unit, next is { Status: "pending" }
                ? ProgramSchedule.Snapshot(p.Row, plan, next) : null,
                personal ? view : null, personal && ProgramRules.RequiresPro(plan));
        });
    }
}
