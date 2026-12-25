using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using EnixFit.Billing;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Progression;

internal sealed class EngineService(ProgressionStore db, EngineEvidence evidence, TimeProvider clock,
    IEntitlements access, IPlanBaselines baselines) : IEngineService
{
    public async Task<EngineBook> ReadAsync(Guid owner, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var state = await db.States.AsNoTracking().SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        if (state == null) return new(owner, 0, "manual", []);
        await evidence.JoinAsync(tx.GetDbTransaction(), owner, false, token);
        var book = await BookAsync(state, token);
        await tx.CommitAsync(token);
        return book;
    }

    private async Task<EngineBook> BookAsync(EngineState state, CancellationToken token)
    {
        var cards = db.Cards.AsNoTracking().Where(c => c.OwnerId == state.OwnerId);
        var recent = cards.OrderByDescending(c => c.ChangedRevision).ThenBy(c => c.Decision == "expired")
            .ThenByDescending(c => c.Id).Take(40).Select(c => c.Id);
        var rows = await cards.Where(c => c.Decision == "accepted" || recent.Contains(c.Id))
            .OrderByDescending(c => c.ChangedRevision).ThenBy(c => c.Decision == "expired")
            .ThenByDescending(c => c.Id).ToArrayAsync(token);
        var results = rows.Select(row => row.Read()).ToArray();
        // Keep the original decision visible and revocable after a downgrade.
        // This response-only marker is never persisted in the card snapshot.
        static bool Pending(EngineCard card) => !card.Restricted && card.Decision is "open" or "accepted";
        static bool NeedsPro(EngineCard card) => Pending(card) && ProgramRules.RequiresPro(card.Options.Strategy);
        bool Candidate(EngineCard card) => state.Mode == "adaptive" && CanSave(card);
        var pro = (results.Any(NeedsPro) || results.Any(Candidate)) &&
            (await access.GetAsync(state.OwnerId, token)).Pro;
        if (!pro)
            for (var index = 0; index < results.Length; index++)
                if (NeedsPro(results[index])) results[index] = results[index] with { Restricted = true };
        var review = results.Where(c => Pending(c) || Candidate(c)).ToArray();
        if (review.Length != 0)
        {
            var context = await evidence.ReadAsync(state.OwnerId,
                review.Select(card => card.Reference.ProgramId).ToArray(), review.Select(card => card.GymId).ToArray(),
                false, token, review.Where(Candidate).Select(c => c.ExerciseId).ToArray());
            for (var index = 0; index < results.Length; index++)
            {
                var card = results[index];
                if (Pending(card) && context.Expiry(state.Mode, card, rows[index].GymRevision) is string reason)
                    results[index] = card with { Decision = "expired", ExpiredReason = reason };
                else if (Candidate(card) && (pro || !RequiresPro(card, context)))
                    results[index] = card with { Baseline = context.Available(card, rows[index].GymRevision) };
            }
        }
        return new(state.OwnerId, state.Revision, state.Mode,
            results.Where((card, i) => i < 40 || card.Decision == "accepted").ToArray());
    }

    public async Task<(EngineBook Book, int Revision)> ApplyAsync(Guid owner, EngineCommand command,
        CancellationToken token)
    {
        if (!Valid(command)) throw new EngineFault(400, "invalid_engine_command");
        var fingerprint = EngineHash.Compute(command);
        await using var tx = await db.Database.BeginTransactionAsync(token);
        await evidence.JoinAsync(tx.GetDbTransaction(), owner, true, token);
        var state = await db.States.SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(
            row => row.OwnerId == owner && row.OperationId == command.OperationId, token);
        if (receipt != null)
        {
            if (!CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint))
                throw new EngineFault(409, "operation_reused");
            var current = await BookAsync(state!, token);
            await tx.CommitAsync(token);
            return (current, receipt.Revision);
        }
        if (state == null)
        {
            state = new EngineState { OwnerId = owner };
            db.States.Add(state);
        }
        if (state.Revision != command.BaseRevision) throw new EngineFault(409, "stale_revision");
        state.Revision++;
        if (command.Action == "mode")
        {
            if (state.Mode != command.Mode) await ExpireAsync(state, null, null, token);
            state.Mode = command.Mode!;
        }
        else if (command.Action == "evaluate") await EvaluateAsync(state, command, token);
        else if (command.Action == "saveBase") await SaveBaseAsync(state, command, token);
        else await DecideAsync(state, command, token);

        db.Operations.Add(new EngineReceipt
        {
            OwnerId = owner,
            OperationId = command.OperationId,
            Revision = state.Revision,
            Fingerprint = fingerprint
        });
        await db.SaveChangesAsync(token);
        var book = await BookAsync(state, token);
        await tx.CommitAsync(token);
        return (book, state.Revision);
    }

    private Task ExpireAsync(EngineState state, Guid? slot, Guid? item, CancellationToken token)
    {
        var active = db.Cards.Where(c => c.OwnerId == state.OwnerId &&
            (c.Decision == "open" || c.Decision == "accepted"));
        if (slot != null) active = active.Where(c => c.SlotId == slot && c.ItemId == item);
        return active.ExecuteUpdateAsync(updates => updates.SetProperty(c => c.Decision, "expired")
            .SetProperty(c => c.ChangedRevision, state.Revision), token);
    }

    private async Task EvaluateAsync(EngineState state, EngineCommand command, CancellationToken token)
    {
        if (ProgramRules.RequiresPro(command.Options!.Strategy) && !(await access.GetAsync(state.OwnerId, token)).Pro)
            throw new EngineFault(403, "feature_required");
        var reference = command.Reference!;
        var item = command.ItemId!.Value;
        var context = await evidence.ReadAsync(state.OwnerId, [reference.ProgramId], [command.GymId], true, token);
        var input = context.Input(state.Mode, reference, item, command.GymId, command.Options!);
        var result = EnixEngine.Evaluate(input);
        await ExpireAsync(state, reference.SlotId, item, token);
        var card = new EngineCard(Guid.NewGuid(), reference, item, input.Exercise.Id,
            input.Exercise.Ru.Name, input.Exercise.En.Name, input.Unit, command.GymId, input.Options,
            clock.GetUtcNow(), result, "open", null, null);
        db.Cards.Add(new CardRow
        {
            OwnerId = state.OwnerId,
            Id = card.Id,
            ProgramId = reference.ProgramId,
            SlotId = reference.SlotId,
            ItemId = item,
            ChangedRevision = state.Revision,
            GymRevision = command.GymId is Guid gymId ? context.Gyms[gymId].Revision : null,
            Snapshot = JsonSerializer.Serialize(card, JsonSerializerOptions.Web)
        });
    }

    private async Task DecideAsync(EngineState state, EngineCommand command, CancellationToken token)
    {
        var row = await db.Cards.SingleOrDefaultAsync(c => c.OwnerId == state.OwnerId && c.Id == command.CardId, token)
            ?? throw new EngineFault(404, "not_found");
        var card = row.Read();
        if (card.Decision != "open" && !(command.Action == "reject" && card.Decision == "accepted"))
            throw new EngineFault(409, "decision_changed");
        if (ProgramRules.RequiresPro(card.Options.Strategy) && !(await access.GetAsync(state.OwnerId, token)).Pro)
        {
            if (command.Action == "accept") throw new EngineFault(403, "feature_required");
            row.Decision = "rejected";
            row.ChangedRevision = state.Revision;
            return;
        }
        var context = await evidence.ReadAsync(state.OwnerId, [row.ProgramId], [card.GymId], true, token);
        if (!context.Current(state.Mode, card, row.GymRevision)) throw new EngineFault(409, "adjustment_changed");
        if (command.Action == "accept")
        {
            var result = card.Result;
            if (state.Mode != "adaptive" || result.Status != "suggest" ||
                result.ProposedWeight is not decimal proposed || result.OriginalWeight is not decimal original)
                throw new EngineFault(409, "not_suggested");
            var chosen = command.Weight ?? proposed;
            if (chosen != proposed && (chosen <= original || chosen > proposed ||
                chosen > original + card.Options.MaxStep || !result.AvailableWeights.Contains(chosen)))
                throw new EngineFault(400, "invalid_weight");
            row.AcceptedWeight = chosen;
            row.Decision = "accepted";
        }
        else row.Decision = "rejected";
        row.ChangedRevision = state.Revision;
    }

    private static bool CanSave(EngineCard card) => card is
    {
        Decision: "applied", Baseline: null, SessionId: not null, AcceptedWeight: > 0 and <= 49999.999m,
        Result: { RuleVersion: EnixEngine.RuleVersion, Status: "suggest", Reason: "increase",
            Goals.Length: > 0, Sources.Length: 2 }
    } && card.AcceptedWeight > card.Result.OriginalWeight;

    private static bool RequiresPro(EngineCard card, EvaluationContext context) =>
        ProgramRules.RequiresPro(card.Options.Strategy) ||
        context.Plans.TryGetValue(card.Reference.ProgramId, out var plan) && plan.RequiresPro;

    private async Task SaveBaseAsync(EngineState state, EngineCommand command, CancellationToken token)
    {
        var row = await db.Cards.SingleOrDefaultAsync(c => c.OwnerId == state.OwnerId && c.Id == command.CardId, token)
            ?? throw new EngineFault(404, "not_found");
        var card = row.Read();
        if (state.Mode != "adaptive" || !CanSave(card) || card.AcceptedWeight != command.Weight)
            throw new EngineFault(409, "adjustment_changed");
        var context = await evidence.ReadAsync(state.OwnerId, [row.ProgramId], [card.GymId], true, token,
            [card.ExerciseId]);
        var pro = (await access.GetAsync(state.OwnerId, token)).Pro;
        if (!pro && RequiresPro(card, context)) throw new EngineFault(403, "feature_required");
        var offer = context.Available(card, row.GymRevision);
        if (offer == null || offer.SessionRevision != command.SourceRevision)
            throw new EngineFault(409, "adjustment_changed");
        try
        {
            row.SavedVersion = await baselines.PublishAsync(state.OwnerId, context.Plans[row.ProgramId].Personal!,
                row.ItemId, row.AcceptedWeight!.Value, pro, token);
        }
        catch (ProgramFault fault)
        {
            throw new EngineFault(fault.Status, fault.Code);
        }
        row.SavedSourceRevision = offer.SessionRevision;
        row.ChangedRevision = state.Revision;
        // The adopted decision remains "applied". Other decisions are tied to the previous version.
        await db.Cards.Where(c => c.OwnerId == state.OwnerId && c.ProgramId == row.ProgramId &&
            (c.Decision == "open" || c.Decision == "accepted")).ExecuteUpdateAsync(updates =>
            updates.SetProperty(c => c.Decision, "expired").SetProperty(c => c.ChangedRevision, state.Revision), token);
    }

    private static bool Valid(EngineCommand command)
    {
        if (command.OperationId == Guid.Empty || command.BaseRevision < 0 ||
            command.ItemId == Guid.Empty || command.GymId == Guid.Empty || command.CardId == Guid.Empty ||
            command.Action != "saveBase" && command.SourceRevision != null)
            return false;
        if (command.Action == "evaluate")
            return command.Mode == null && command.Reference is { Version: > 0 } reference &&
                reference.ProgramId != Guid.Empty && reference.SlotId != Guid.Empty && command.ItemId != null &&
                command.Options != null && EnixEngine.Valid(command.Options) &&
                command.CardId == null && command.Weight == null;
        if (command.Reference != null || command.ItemId != null || command.GymId != null || command.Options != null)
            return false;
        if (command.Action == "mode")
            return command.Mode is "manual" or "adaptive" && command.CardId == null && command.Weight == null;
        return command.Mode == null && command.CardId != null && (command.Action switch
        {
            "accept" => command.Weight == null || command.Weight is > 0 and <= 99999.999m &&
                decimal.Round(command.Weight.Value, 3) == command.Weight.Value,
            "reject" => command.Weight == null,
            "saveBase" => command.SourceRevision > 0 && command.Weight is > 0 and <= 49999.999m &&
                decimal.Round(command.Weight.Value, 3) == command.Weight.Value,
            _ => false
        });
    }
}
