using System.Data.Common;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

public interface IProgramsData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
}

internal sealed class ProgramsData(ProgramStore db) : IProgramsData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var primary = await db.PrimaryPrograms.AsNoTracking().SingleOrDefaultAsync(p => p.OwnerId == owner, token);
        var plans = new
        {
            Programs = db.Programs.AsNoTracking().Where(p => p.OwnerId == owner).OrderBy(p => p.Id)
                .Select(p => new { p.Id, p.Revision, p.Version, Slots = p.ReadSlots() }).AsAsyncEnumerable(),
            Versions = db.Versions.AsNoTracking().Where(v => v.OwnerId == owner).OrderBy(v => v.ProgramId)
                .ThenBy(v => v.Number).Select(v => new { v.ProgramId, v.Number, Plan = v.ReadPlan() }).AsAsyncEnumerable(),
            Cycles = db.Cycles.AsNoTracking().Where(c => c.OwnerId == owner).OrderBy(c => c.ProgramId)
                .ThenBy(c => c.FirstOrdinal).Select(c => new
                {
                    c.ProgramId,
                    c.Version,
                    c.FirstOrdinal,
                    Slots = JsonSerializer.Deserialize<PlanSlot[]>(c.Slots, JsonSerializerOptions.Web)
                }).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        json.Value("primaryProgramId", primary?.SelectedId);
        json.Value("primaryRevision", primary?.Revision ?? 0);
        await json.RowsAsync("programs", plans.Programs);
        await json.RowsAsync("versions", plans.Versions);
        await json.RowsAsync("cycles", plans.Cycles);
        await json.FinishAsync();
    }
}
