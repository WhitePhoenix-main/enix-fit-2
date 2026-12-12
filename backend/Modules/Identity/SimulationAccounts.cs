using System.Data.Common;
using EnixFit.Billing;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Identity;

internal sealed class SimulationAccounts(IdentityStore db) : ISimulationAccounts
{
    public async Task<bool> LockSyntheticAsync(DbTransaction transaction, Guid owner, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        // The same account lock orders changes with suspension and permanent deletion.
        var user = await db.Users.FromSql($"""
            SELECT * FROM identity."AspNetUsers" WHERE "Id" = {owner} FOR NO KEY UPDATE
            """).AsNoTracking().SingleOrDefaultAsync(token);
        return user is { DeleteAt: null, Email: { } email } &&
            email.EndsWith("@example.invalid", StringComparison.OrdinalIgnoreCase);
    }
}
