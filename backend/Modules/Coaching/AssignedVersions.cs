using System.Data.Common;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Coaching;

internal sealed class AssignedVersions(CoachingStore db) : IAssignedVersions
{
    public async Task<IReadOnlyDictionary<Guid, int>> ForClientAsync(DbTransaction tx, Guid owner, Guid[] programs,
        CancellationToken token)
    {
        if (db.Database.CurrentTransaction?.GetDbTransaction() != tx)
        {
            db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
            await db.Database.UseTransactionAsync(tx, token);
        }
        return await (from assignment in db.Assignments.AsNoTracking()
                      join link in db.Links on assignment.LinkId equals link.Id
                      where (link.FirstCoaches ? link.SecondId : link.FirstId) == owner &&
                          assignment.CopyId != null && programs.Contains(assignment.CopyId.Value)
                      select new { Id = assignment.CopyId!.Value, assignment.ManagedVersion })
            .ToDictionaryAsync(a => a.Id, a => a.ManagedVersion, token);
    }
}
