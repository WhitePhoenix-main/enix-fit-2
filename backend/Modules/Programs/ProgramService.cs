using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using EnixFit.Billing;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

internal sealed class ProgramService(ProgramStore db, IExerciseLookup lookup, TimeProvider clock,
    IEntitlements access) : IProgramService
{
    private static readonly JsonSerializerOptions HashOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new CanonicalNumber() }
    };

    public async Task<ProgramBook> ReadAsync(Guid owner, CancellationToken token)
    {
        // One database snapshot for both the list and the owner's selected program.
        var programs = await (from program in db.Current(owner)
                              join preference in db.PrimaryPrograms on program.Row.OwnerId equals preference.OwnerId
                                  into preferences
                              from selected in preferences.DefaultIfEmpty()
                              orderby program.Row.Id
                              select new { program.Row, program.Version, Selected = selected })
            .AsNoTracking().ToArrayAsync(token);
        var primary = programs.FirstOrDefault()?.Selected;
        var now = clock.GetUtcNow();
        return new(owner, programs.Select(p => ProgramSchedule.View(p.Row, p.Version.ReadPlan(), now)).ToArray(),
            primary?.SelectedId, primary?.Revision ?? 0);
    }

    private async Task<ProgramReceipt?> ReceiptAsync(Guid owner, Guid operationId, byte[] fingerprint,
        CancellationToken token)
    {
        var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(
            r => r.OwnerId == owner && r.OperationId == operationId, token);
        if (receipt != null && !CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint))
            throw new ProgramFault(409, "operation_reused");
        return receipt;
    }

    public async Task<(ProgramBook Book, int Revision)> SetPrimaryAsync(Guid owner, PrimaryProgramCommand command,
        CancellationToken token)
    {
        if (command.OperationId == Guid.Empty || command.ProgramId == Guid.Empty || command.BaseRevision < 0)
            throw new ProgramFault(400, "invalid_program");
        var fingerprint = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command, HashOptions));
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        await db.LockAsync(owner, token);
        var receipt = await ReceiptAsync(owner, command.OperationId, fingerprint, token);
        if (receipt == null)
        {
            if (command.ProgramId is Guid id &&
                !await db.Programs.AnyAsync(p => p.OwnerId == owner && p.Id == id, token))
                throw new ProgramFault(404, "not_found");
            var primary = await db.PrimaryPrograms.SingleOrDefaultAsync(p => p.OwnerId == owner, token);
            if ((primary?.Revision ?? 0) != command.BaseRevision) throw new ProgramFault(409, "stale_revision");
            if (command.ProgramId == null && primary?.IsPinned != true)
                throw new ProgramFault(409, "no_primary");
            if (primary == null)
            {
                primary = new PrimaryProgramRow { OwnerId = owner };
                db.PrimaryPrograms.Add(primary);
            }
            primary.ProgramId = command.ProgramId ?? primary.ProgramId;
            primary.IsPinned = command.ProgramId.HasValue;
            primary.Revision++;
            receipt = new ProgramReceipt
            {
                OwnerId = owner,
                ProgramId = primary.ProgramId,
                OperationId = command.OperationId,
                Revision = primary.Revision,
                Fingerprint = fingerprint
            };
            db.Operations.Add(receipt);
            await db.SaveChangesAsync(token);
        }
        // A replay acknowledges the original write, while the body reflects any later choice.
        var book = await ReadAsync(owner, token);
        await transaction.CommitAsync(token);
        return (book, receipt.Revision);
    }

    public async Task<(ProgramView View, int Revision)> ApplyAsync(Guid owner, ProgramCommand command,
        CancellationToken token)
    {
        if (!ProgramRules.ValidCommand(command)) throw new ProgramFault(400, "invalid_program");
        var fingerprint = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command, HashOptions));
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        await db.LockAsync(owner, token);
        var receipt = await ReceiptAsync(owner, command.OperationId, fingerprint, token);

        var id = receipt?.ProgramId ?? command.ProgramId;
        var current = id == null ? null : await db.Current(owner).SingleOrDefaultAsync(p => p.Row.Id == id, token);
        if (current == null && id != null) throw new ProgramFault(404, "not_found");
        var now = clock.GetUtcNow();
        if (receipt != null)
        {
            await transaction.CommitAsync(token);
            return (ProgramSchedule.View(current!.Row, current.Version.ReadPlan(), now), receipt.Revision);
        }
        if (current != null && current.Row.Revision != command.BaseRevision)
            throw new ProgramFault(409, "stale_revision");

        var create = current == null || command.Action == "copy";
        var row = create ? new ProgramRow { OwnerId = owner, Id = Guid.NewGuid() } : current!.Row;
        if (create) db.Programs.Add(row);
        var old = current?.Version.ReadPlan();
        var plan = command.Action switch
        {
            "publish" => command.Plan!,
            "copy" => ProgramRules.Copy(old!, ProgramSchedule.Today(old!, now)),
            _ => old!
        };
        if (command.Action is "publish" or "copy")
        {
            var items = plan.Blocks.SelectMany(b => b.Days).SelectMany(d => d.Items).ToArray();
            await ProgramRules.CheckExercisesAsync(lookup, owner, items, token);
            if (ProgramRules.RequiresPro(plan) && !(await access.GetAsync(owner, token)).Pro)
                throw new ProgramFault(403, "feature_required");
            var slots = ProgramSchedule.Publish(row, create ? null : old, plan, now);
            row.Version++;
            db.Versions.Add(new ProgramVersion
            {
                OwnerId = owner,
                ProgramId = row.Id,
                Number = row.Version,
                Plan = JsonSerializer.Serialize(plan, JsonSerializerOptions.Web)
            });
            ProgramSchedule.Store(db, row, plan, slots);
        }
        else ProgramSchedule.Change(db, row, plan, command, now);

        row.Revision++;
        db.Operations.Add(new ProgramReceipt
        {
            OwnerId = owner,
            ProgramId = row.Id,
            OperationId = command.OperationId,
            Revision = row.Revision,
            Fingerprint = fingerprint
        });
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return (ProgramSchedule.View(row, plan, now), row.Revision);
    }

    private sealed class CanonicalNumber : JsonConverter<decimal>
    {
        public override decimal Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
            reader.GetDecimal();

        public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options) =>
            writer.WriteRawValue(value.ToString("G29", CultureInfo.InvariantCulture));
    }
}
