using System.Data.Common;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

public sealed record PendingPlan(string Unit, PlanSnapshot? Snapshot);

public interface IPlanPreview
{
    Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token);
    Task<IReadOnlyDictionary<Guid, PendingPlan>> ReadAsync(Guid owner, Guid[] programs,
        DateTimeOffset instant, CancellationToken token);
}

internal sealed class PlanPreview(ProgramStore db) : IPlanPreview
{
    public async Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        if (write) await db.LockAsync(owner, token);
    }

    public async Task<IReadOnlyDictionary<Guid, PendingPlan>> ReadAsync(Guid owner, Guid[] programs,
        DateTimeOffset instant, CancellationToken token)
    {
        var current = await db.Current(owner).AsNoTracking().Where(p => programs.Contains(p.Row.Id))
            .ToArrayAsync(token);
        return current.ToDictionary(p => p.Row.Id, p =>
        {
            var plan = p.Version.ReadPlan();
            var next = ProgramSchedule.View(p.Row, plan, instant).Next;
            return new PendingPlan(plan.Unit, next is { Status: "pending" }
                ? ProgramSchedule.Snapshot(p.Row, plan, next) : null);
        });
    }
}
