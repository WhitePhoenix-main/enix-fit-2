using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Training;

internal sealed class TrainingImports(TrainingStore db, IGymEvidence exercises, IExerciseLookup lookup,
    TimeProvider clock) : ITrainingImports
{
    private static ImportFault Invalid() => new(400, "invalid_request");

    private static TimeZoneInfo Validate(ImportRequest input)
    {
        if (input?.Csv == null || input.Unit is not ("kg" or "lb") || input.TimeZone is not { Length: > 0 and <= 128 } ||
            input.TimeZone.Any(char.IsControl) ||
            !TimeZoneInfo.TryFindSystemTimeZoneById(input.TimeZone, out var zone) ||
            input.TimeZone != "UTC" && (!input.TimeZone.Contains('/') || !zone.HasIanaId) ||
            input.Mappings == null)
            throw Invalid();
        if (input.Csv.Length > TrainingCsv.MaxBytes || Encoding.UTF8.GetByteCount(input.Csv) > TrainingCsv.MaxBytes ||
            input.Mappings.Length > TrainingCsv.MaxMovements)
            throw TrainingCsv.TooLarge();
        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var mapping in input.Mappings)
            if (mapping == null || mapping.ExerciseId == Guid.Empty || !ImportRow.ValidName(mapping.Name) ||
                !names.Add(mapping.Name))
                throw Invalid();
        return zone;
    }

    private static byte[] Hash<T>(T value) => SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value));

    private static string Content(ImportRequest input) => Convert.ToHexStringLower(Hash(new
    {
        input.Csv,
        input.Unit,
        input.TimeZone,
        Mappings = input.Mappings.OrderBy(m => m.Name, StringComparer.Ordinal)
    }));

    public async Task<ImportReport> PreviewAsync(Guid owner, ImportRequest request, CancellationToken token)
    {
        var zone = Validate(request);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var result = await ReviewAsync(owner, request, zone, Content(request), token);
        await tx.CommitAsync(token);
        return result.Report;
    }

    public async Task<ImportReport> CommitAsync(Guid owner, ImportCommit request, CancellationToken token)
    {
        if (request.OperationId == Guid.Empty || request.PreviewId is not { Length: 64 } ||
            request.PreviewId.AsSpan().ContainsAnyExcept("0123456789abcdef"))
            throw Invalid();
        var input = request.Input;
        var zone = Validate(input);
        var content = Content(input);
        var fingerprint = Hash(new { request.PreviewId, content });
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var counter = await db.LockAsync(owner, token);
        var receipt = await db.ImportReceipts.AsNoTracking().SingleOrDefaultAsync(r =>
            r.OwnerId == owner && r.OperationId == request.OperationId, token);
        if (receipt != null)
        {
            if (!CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint))
                throw new ImportFault(409, "operation_reused");
            var replay = JsonSerializer.Deserialize<ImportReport>(receipt.Report, JsonSerializerOptions.Web)!;
            await tx.CommitAsync(token);
            return replay;
        }

        var (batch, report) = await ReviewAsync(owner, input, zone, content, token);
        if (report.PreviewId != request.PreviewId) throw new ImportFault(409, "stale_preview");
        if (!report.Workouts.Any(w => w.Status == "ready")) throw Invalid();
        var now = clock.GetUtcNow();
        for (int i = 0; i < batch.Groups.Length; i++)
        {
            if (report.Workouts[i].Status != "ready") continue;
            var group = batch.Groups[i];
            var session = group.Materialize(owner, input);
            db.Sessions.Add(session);
            foreach (var key in group.SourceKeys)
                db.ImportSources.Add(new ImportSource
                {
                    OwnerId = owner,
                    SourceKey = key,
                    SessionId = session.Id
                });
            db.Operations.Add(new OperationReceipt
            {
                OwnerId = owner,
                OperationId = Guid.NewGuid(),
                SessionId = session.Id,
                Sequence = ++counter.Sequence,
                Revision = session.Revision,
                Action = "import",
                OccurredAt = session.FinishedAt!.Value,
                AppliedAt = now,
                Fingerprint = fingerprint
            });
            report.Workouts[i] = report.Workouts[i] with { Status = "imported" };
        }
        db.ImportReceipts.Add(new ImportReceipt
        {
            OwnerId = owner,
            OperationId = request.OperationId,
            Fingerprint = fingerprint,
            Report = JsonSerializer.Serialize(report, JsonSerializerOptions.Web)
        });
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return report;
    }

    private async Task<(ImportBatch Batch, ImportReport Report)> ReviewAsync(Guid owner, ImportRequest request,
        TimeZoneInfo zone, string content, CancellationToken token)
    {
        await exercises.JoinAsync(db.Database.CurrentTransaction!.GetDbTransaction(), token);
        var exerciseIds = request.Mappings.Select(m => m.ExerciseId).Distinct().ToArray();
        var available = await lookup.ForOwnerAsync(owner, exerciseIds, token);
        var batch = ImportBatch.Parse(request, zone, available, clock.GetUtcNow());
        var groups = batch.Groups;
        var keys = groups.SelectMany(g => g.SourceKeys).Distinct().ToArray();
        var instants = groups.Select(g => g.First.Start).OfType<DateTimeOffset>().ToArray();
        var ids = groups.Select(g => g.First.ExternalId).OfType<Guid>().ToArray();
        var known = await db.ImportSources.Where(s => s.OwnerId == owner && keys.Contains(s.SourceKey))
            .Select(s => s.SourceKey).ToHashSetAsync(token);
        var matches = await db.Sessions.Where(s => s.OwnerId == owner &&
                (ids.Contains(s.Id) || s.Status != "discarded" && instants.Contains(s.StartedAt)))
            .Select(s => new { s.Id, s.StartedAt }).ToArrayAsync(token);
        var knownIds = matches.Select(s => s.Id).ToHashSet();
        var seen = matches.Select(s => s.StartedAt).ToHashSet();
        var workouts = new List<ImportWorkout>();
        var issues = new List<ImportIssue>();
        foreach (var group in groups)
        {
            var first = group.First;
            var duplicate = group.SourceKeys.Any(known.Contains) ||
                first.ExternalId.HasValue && knownIds.Contains(first.ExternalId.Value) ||
                first.Start.HasValue && seen.Contains(first.Start.Value);
            var status = group.Invalid ? "invalid" : duplicate ? "duplicate" : "ready";
            if (status == "ready")
            {
                seen.Add(first.Start!.Value);
                known.UnionWith(group.SourceKeys);
            }
            workouts.Add(new(first.Line, first.Start, first.Title, status, group.Rows.Select(r => r.Preview).ToArray()));
            foreach (var row in group.Rows)
                issues.AddRange(row.Errors.Select(code => new ImportIssue(row.Line, code)));
        }
        var report = new ImportReport(owner, batch.Format, "", request.Unit, request.TimeZone,
            batch.Movements, workouts.ToArray(), issues.OrderBy(i => i.Line).ThenBy(i => i.Code, StringComparer.Ordinal)
                .ToArray());
        var stamp = Hash(new
        {
            content,
            report,
            Exercises = available.Values.OrderBy(e => e.Id).Select(e => new
            {
                e.Id,
                e.Version,
                English = e.En.Name,
                Russian = e.Ru.Name,
                e.Load,
                e.Primary,
                e.Secondary,
                e.Equipment
            })
        });
        return (batch, report with { PreviewId = Convert.ToHexStringLower(stamp) });
    }
}
