using System.Data.Common;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Body;

public sealed class BodyMediaUnavailableException : Exception;

public interface IBodyData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
    Task WritePhotosAsync(DbTransaction tx, Guid owner, Func<Guid, byte[], Task> add, CancellationToken token);
    Task QueuePhotosAsync(DbTransaction tx, Guid owner, CancellationToken token);
}

internal sealed class BodyData(BodyStore db, PhotoStorage storage) : IBodyData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        if (db.Database.CurrentTransaction?.GetDbTransaction() == tx) return;
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task QueuePhotosAsync(DbTransaction tx, Guid owner, CancellationToken token)
    {
        await JoinAsync(tx, token);
        await db.Database.ExecuteSqlAsync($"""
            SELECT "OwnerId" FROM body."States" WHERE "OwnerId" = {owner} FOR UPDATE
            """, token);
        // Insert before Identity's FK cascade. This queue is deliberately independent of the owner.
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO body."PhotoDeletes" ("OwnerId","PhotoId","ObjectKey","DueAt")
            SELECT "OwnerId","Id","ObjectKey",CURRENT_TIMESTAMP
              FROM body."Photos" WHERE "OwnerId" = {owner}
            ON CONFLICT ("OwnerId","PhotoId") DO NOTHING
            """, token);
    }

    public async Task WritePhotosAsync(DbTransaction tx, Guid owner, Func<Guid, byte[], Task> add, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var rows = db.Photos.AsNoTracking().Where(p => p.OwnerId == owner).OrderBy(p => p.Id).AsAsyncEnumerable();
        await foreach (var row in rows.WithCancellation(token))
        {
            byte[] png;
            try { png = await storage.ReadAsync(row, token); }
            catch (BodyFault) { throw new BodyMediaUnavailableException(); }
            try { await add(row.Id, png); }
            finally { System.Security.Cryptography.CryptographicOperations.ZeroMemory(png); }
        }
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var body = new
        {
            Metrics = db.Metrics.AsNoTracking().Where(m => m.OwnerId == owner && m.Name != null)
                .OrderBy(m => m.Key).Select(m => new BodyMetric(m.Key, m.Name!)).AsAsyncEnumerable(),
            Entries = db.Entries.AsNoTracking().Where(e => e.OwnerId == owner).OrderBy(e => e.Date)
                .ThenBy(e => e.Metric).Select(e => new BodyEntry(e.Id, e.Metric, e.Date, e.Value, e.Unit))
                .AsAsyncEnumerable(),
            Goals = db.Goals.AsNoTracking().Where(g => g.OwnerId == owner).OrderBy(g => g.Metric)
                .Select(g => new BodyGoal(g.Metric, g.Value, g.Unit)).AsAsyncEnumerable(),
            Photos = db.Photos.AsNoTracking().Where(p => p.OwnerId == owner).OrderBy(p => p.Id)
                .Select(p => new BodyPhoto(p.Id, p.Date, p.Width, p.Height)).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        await json.RowsAsync("metrics", body.Metrics);
        await json.RowsAsync("entries", body.Entries);
        await json.RowsAsync("goals", body.Goals);
        await json.RowsAsync("photos", body.Photos);
        await json.FinishAsync();
    }
}
