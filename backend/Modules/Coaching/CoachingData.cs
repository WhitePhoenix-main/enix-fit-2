using System.Data.Common;
using System.Text.Json;
using EnixFit.Billing;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Coaching;

public interface ICoachingData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
    Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token);
}

internal sealed class CoachingData(CoachingStore db, IEntitlements access) : ICoachingData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token)
    {
        await JoinAsync(tx, token);
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1162758488, 13)", token);
        var state = await db.States.SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        if (state == null)
        {
            state = new CoachState { OwnerId = owner };
            db.States.Add(state);
        }
        state.Suspended = suspended;
        state.Revision++;
        var peers = db.Links.Where(l => l.FirstId == owner || l.SecondId == owner)
            .Select(l => l.FirstId == owner ? l.SecondId : l.FirstId);
        await db.States.Where(s => peers.Contains(s.OwnerId))
            .ExecuteUpdateAsync(set => set.SetProperty(s => s.Revision, s => s.Revision + 1), token);
        await db.SaveChangesAsync(token);
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var trainer = (await access.GetAsync(owner, token)).Trainer;
        var links = db.Links.AsNoTracking().Where(l => (l.FirstId == owner || l.SecondId == owner) &&
            !db.States.Any(s => s.Suspended && (s.OwnerId == l.FirstId || s.OwnerId == l.SecondId)));
        var coaching = new
        {
            Links = links.OrderBy(l => l.Id).Select(l => new
            {
                AsCoach = l.FirstCoaches == (l.FirstId == owner),
                MyAlias = l.FirstCoaches == (l.FirstId == owner) ? l.CoachAlias : l.ClientAlias,
                l.Accepted,
                Results = trainer || l.FirstCoaches != (l.FirstId == owner) ? (bool?)l.Results : null,
                SetDetails = trainer || l.FirstCoaches != (l.FirstId == owner) ? (bool?)l.SetDetails : null,
                Feedback = trainer || l.FirstCoaches != (l.FirstId == owner) ? (bool?)l.Feedback : null
            }).AsAsyncEnumerable(),
            Assignments = (from a in db.Assignments.AsNoTracking()
                           join l in links on a.LinkId equals l.Id
                           where l.Accepted
                           orderby a.Id
                           select new
                           {
                               ProgramId = l.FirstCoaches == (l.FirstId == owner) ? (Guid?)a.ProgramId : a.CopyId,
                               Taken = trainer || l.FirstCoaches != (l.FirstId == owner) ? (bool?)(a.CopyId != null) : null
                           }).AsAsyncEnumerable(),
            AuthoredMessages = (from m in db.Messages.AsNoTracking()
                                join l in links on m.LinkId equals l.Id
                                where l.Accepted && m.ByCoach == (l.FirstCoaches == (l.FirstId == owner))
                                orderby m.At, m.Id
                                select new { m.ByCoach, m.Text, m.At }).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        await json.RowsAsync("links", coaching.Links);
        await json.RowsAsync("assignments", coaching.Assignments);
        await json.RowsAsync("authoredMessages", coaching.AuthoredMessages);
        await json.FinishAsync();
    }
}
