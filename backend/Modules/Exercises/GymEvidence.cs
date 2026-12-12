using System.Data.Common;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Exercises;

public sealed record GymSnapshot(int Revision, Gym Gym);

public interface IGymEvidence
{
    Task JoinAsync(DbTransaction transaction, CancellationToken token);
    Task<IReadOnlyDictionary<Guid, GymSnapshot>> ReadAsync(Guid owner, Guid[] ids, bool lockRows,
        CancellationToken token);
}

internal sealed class GymEvidence(ExerciseStore db) : IGymEvidence
{
    public async Task JoinAsync(DbTransaction transaction, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
    }

    public async Task<IReadOnlyDictionary<Guid, GymSnapshot>> ReadAsync(Guid owner, Guid[] ids, bool lockRows,
        CancellationToken token)
    {
        if (ids.Length == 0) return new Dictionary<Guid, GymSnapshot>();
        // Gym updates always increment the parent revision. Lock it before
        // reading items so a concurrent edit cannot slip between check and use.
        if (lockRows)
            await db.Database.ExecuteSqlAsync($"""
                SELECT "Id" FROM exercises."Gyms"
                WHERE "OwnerId" = {owner} AND "Id" = ANY({ids}) ORDER BY "Id" FOR SHARE
                """, token);
        var rows = await db.Gyms.AsNoTracking().Where(gym => gym.OwnerId == owner && ids.Contains(gym.Id))
            .Include(gym => gym.Items).ToArrayAsync(token);
        return rows.ToDictionary(gym => gym.Id, gym => new GymSnapshot(gym.Revision, Gym.From(gym)));
    }
}
