using System.Data.Common;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Progression;

public interface IProgressionData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
}

internal sealed class ProgressionData(ProgressionStore db) : IProgressionData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var state = await db.States.AsNoTracking().SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        var progression = new
        {
            Mode = state?.Mode ?? "manual",
            Revision = state?.Revision ?? 0,
            Cards = db.Cards.AsNoTracking().Where(c => c.OwnerId == owner).OrderBy(c => c.Id)
                .Select(c => c.Read()).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        json.Value("mode", progression.Mode);
        json.Value("revision", progression.Revision);
        await json.RowsAsync("cards", progression.Cards);
        await json.FinishAsync();
    }
}
