using System.Data.Common;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Identity;

public interface IViewerZone
{
    Task JoinAsync(DbTransaction transaction, CancellationToken token);
    Task<string> ViewerZoneAsync(Guid viewer, CancellationToken token);
}

// Social supplies only the IDs for which both an accepted relationship
// and the other user's explicit name opt-in were verified.
public interface ISocialProfiles : IViewerZone
{
    Task<IReadOnlyDictionary<Guid, string>> NamesAsync(Guid[] permittedFriends, CancellationToken token);
}

internal sealed class SocialProfiles(IdentityStore db) : ISocialProfiles
{
    public async Task JoinAsync(DbTransaction transaction, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
    }

    public async Task<IReadOnlyDictionary<Guid, string>> NamesAsync(Guid[] permittedFriends, CancellationToken token)
    {
        if (permittedFriends.Length == 0) return new Dictionary<Guid, string>();
        return await db.Profiles.AsNoTracking().Where(p => p.Onboarded && permittedFriends.Contains(p.UserId))
            .Select(p => new { p.UserId, p.DisplayName }).ToDictionaryAsync(p => p.UserId, p => p.DisplayName, token);
    }

    public async Task<string> ViewerZoneAsync(Guid viewer, CancellationToken token) =>
        await db.Profiles.AsNoTracking().Where(p => p.UserId == viewer && p.Onboarded)
            .Select(p => p.TimeZone).SingleOrDefaultAsync(token) ?? "UTC";
}
