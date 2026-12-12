using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace EnixFit.Body;

internal sealed class PhotoCleanup(IServiceScopeFactory scopes, PhotoStorage storage, ILogger<PhotoCleanup> logger)
    : BackgroundService
{
    public static BodyPhotoDeleteRow Pending(BodyPhotoRow row, DateTimeOffset due) => new()
    {
        OwnerId = row.OwnerId,
        PhotoId = row.Id,
        ObjectKey = row.ObjectKey,
        DueAt = due
    };

    public async Task StoreAsync(BodyStore db, BodyPhotoRow row, PhotoUpload upload, CancellationToken token)
    {
        if (!storage.Enabled) throw new BodyFault(503, "photo_unavailable");
        // This obligation commits independently BEFORE starting PUT. It survives a process crash,
        // a rejected database commit and even a timeout after the object reached the server.
        await using (var scope = scopes.CreateAsyncScope())
        {
            var other = scope.ServiceProvider.GetRequiredService<BodyStore>();
            other.PhotoDeletes.Add(Pending(row, DateTimeOffset.UtcNow.AddMinutes(5)));
            await other.SaveChangesAsync(token);
        }
        // Delete the obligation under the book transaction. Its row lock serializes cleanup
        // against the upload. A successful commit publishes metadata and disarms cleanup together.
        int claimed = await db.PhotoDeletes.Where(x => x.OwnerId == row.OwnerId && x.PhotoId == row.Id &&
            x.ObjectKey == row.ObjectKey).ExecuteDeleteAsync(token);
        if (claimed != 1) throw new BodyFault(503, "photo_unavailable");
        await storage.SaveAsync(row, upload, token);
        db.Photos.Add(row);
    }

    public async Task TryRemoveAsync(BodyPhotoDeleteRow pending, CancellationToken token)
    {
        if (!storage.Enabled) return;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<BodyStore>();
            await using var tx = await db.Database.BeginTransactionAsync(token);
            int claimed = await db.PhotoDeletes.Where(x => x.OwnerId == pending.OwnerId &&
                x.PhotoId == pending.PhotoId && x.ObjectKey == pending.ObjectKey && x.DueAt <= DateTimeOffset.UtcNow)
                .ExecuteDeleteAsync(token);
            if (claimed == 0) return;
            // Never remove a referenced object, including after an ambiguous commit.
            if (!await db.Photos.AnyAsync(p => p.ObjectKey == pending.ObjectKey, token))
            {
                try
                {
                    await storage.RemoveAsync(pending.ObjectKey, token);
                }
                catch (BodyFault)
                {
                    // Delay failed keys so the oldest failures cannot starve the rest of the queue.
                    pending.DueAt = DateTimeOffset.UtcNow.AddMinutes(2);
                    db.PhotoDeletes.Add(pending);
                    await db.SaveChangesAsync(token);
                    logger.LogWarning("A photo deletion is pending storage recovery.");
                }
            }
            await tx.CommitAsync(token);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            // Metadata deletion has already committed. Rollback keeps the pending row for the worker.
        }
        catch (Exception)
        {
            logger.LogWarning("A photo cleanup transaction will be retried.");
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!storage.Enabled) return;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<BodyStore>();
                var pending = await db.PhotoDeletes.AsNoTracking().Where(p => p.DueAt <= DateTimeOffset.UtcNow)
                    .OrderBy(p => p.DueAt).ThenBy(p => p.PhotoId).Take(16).ToArrayAsync(stoppingToken);
                foreach (var row in pending) await TryRemoveAsync(row, stoppingToken);
            }
            catch (Exception) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("The photo cleanup queue could not be read.");
            }
        }
    }
}
