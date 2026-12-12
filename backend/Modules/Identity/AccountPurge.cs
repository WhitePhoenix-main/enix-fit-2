using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace EnixFit.Identity;

internal sealed class AccountPurge(IdentityStore db, TimeProvider clock, IAccountData data)
{
    internal Task<Guid[]> DueAsync(CancellationToken token)
    {
        var now = clock.GetUtcNow();
        return db.Users.AsNoTracking().Where(u => u.DeleteAt <= now)
            .OrderBy(u => u.DeleteAt).ThenBy(u => u.Id).Take(16).Select(u => u.Id).ToArrayAsync(token);
    }

    internal async Task<bool> RemoveAsync(Guid owner, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var now = clock.GetUtcNow();
        var due = await db.Users.FromSql($"""
            SELECT * FROM identity."AspNetUsers"
            WHERE "Id" = {owner} AND "DeleteAt" IS NOT NULL AND "DeleteAt" <= {now}
            FOR NO KEY UPDATE SKIP LOCKED
            """).AsNoTracking().SingleOrDefaultAsync(token);
        if (due == null) return false;
        // The outbox survives deletion of Body metadata. Both changes commit or neither does.
        await data.QueuePhotosAsync(tx.GetDbTransaction(), due.Id, token);
        var deleted = await db.Users.Where(u => u.Id == due.Id && u.DeleteAt <= now).ExecuteDeleteAsync(token);
        if (deleted != 1) return false;
        await tx.CommitAsync(token);
        return true;
    }
}

public sealed class AccountPurgeWorker(IServiceScopeFactory scopes, ILogger<AccountPurgeWorker> audit)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scan = scopes.CreateAsyncScope();
                var due = await scan.ServiceProvider.GetRequiredService<AccountPurge>().DueAsync(stoppingToken);
                foreach (var owner in due)
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var purge = scope.ServiceProvider.GetRequiredService<AccountPurge>();
                    if (await purge.RemoveAsync(owner, stoppingToken))
                        audit.LogInformation("Expired account removed, media queued");
                }
            }
            catch (Exception) when (!stoppingToken.IsCancellationRequested)
            {
                audit.LogWarning("Account cleanup could not finish. Will retry.");
            }
        }
    }
}
