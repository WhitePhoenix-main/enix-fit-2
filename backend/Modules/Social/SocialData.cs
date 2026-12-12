using System.Data.Common;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Social;

public interface ISocialData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
    Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token);
}

internal sealed class SocialData(SocialStore db) : ISocialData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token)
    {
        await JoinAsync(tx, token);
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1162758488, 12)", token);
        var state = await db.States.SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        if (state == null)
        {
            state = new SocialState { OwnerId = owner };
            db.States.Add(state);
        }
        state.Suspended = suspended;
        state.Revision++;
        var peers = db.Contacts.Where(l => l.FirstId == owner || l.SecondId == owner)
            .Select(l => l.FirstId == owner ? l.SecondId : l.FirstId);
        await db.States.Where(s => peers.Contains(s.OwnerId))
            .ExecuteUpdateAsync(set => set.SetProperty(s => s.Revision, s => s.Revision + 1), token);
        await db.SaveChangesAsync(token);
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var active = db.Contacts.AsNoTracking().Where(c => (c.FirstId == owner || c.SecondId == owner) &&
            !db.States.Any(s => s.Suspended && (s.OwnerId == c.FirstId || s.OwnerId == c.SecondId)));
        var social = new
        {
            ShowName = await db.States.Where(s => s.OwnerId == owner).Select(s => s.ShowName)
                .SingleOrDefaultAsync(token),
            Contacts = active.OrderBy(c => c.Id).Select(c => new
            {
                MyAlias = c.FirstId == owner ? c.FirstAlias : c.SecondAlias,
                Status = c.Status(owner)
            }).AsAsyncEnumerable(),
            Sent = (from grant in db.Grants.AsNoTracking()
                    join contact in active on grant.ContactId equals contact.Id
                    where grant.SenderId == owner && contact.Accepted
                    orderby grant.ProgramId, grant.Version
                    select new { grant.ProgramId, grant.Version }).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        json.Value("showName", social.ShowName);
        await json.RowsAsync("contacts", social.Contacts);
        await json.RowsAsync("sent", social.Sent);
        await json.FinishAsync();
    }
}
