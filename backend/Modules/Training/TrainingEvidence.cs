using System.Data.Common;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Training;

public interface ITrainingEvidence
{
    Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token);
    Task<WorkoutSession[]> RecentAsync(Guid owner, CancellationToken token);
}

public interface IWorkoutAdjustments
{
    // null means at least one requested decision is no longer applicable.
    Task<AppliedTarget[]?> ApplyAsync(DbTransaction transaction, Guid owner, Guid sessionId, PlanSnapshot plan,
        string unit, Guid[] cardIds, CancellationToken token);
}

internal sealed class TrainingEvidence(TrainingStore db) : ITrainingEvidence
{
    public async Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        if (write) await db.LockAsync(owner, token);
    }

    public async Task<WorkoutSession[]> RecentAsync(Guid owner, CancellationToken token)
    {
        var rows = await db.Sessions.AsNoTracking().Where(row => row.OwnerId == owner && row.Status == "completed")
            .OrderByDescending(row => row.FinishedAt).ThenByDescending(row => row.Id).Take(50).ToArrayAsync(token);
        return rows.Select(row => row.ToSession()).ToArray();
    }
}
