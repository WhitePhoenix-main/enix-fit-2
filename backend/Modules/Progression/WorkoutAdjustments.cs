using System.Data.Common;
using EnixFit.Billing;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Progression;

internal sealed class WorkoutAdjustments(ProgressionStore db, EngineEvidence evidence,
    IEntitlements access) : IWorkoutAdjustments
{
    public async Task<AppliedTarget[]?> ApplyAsync(DbTransaction transaction, Guid owner, Guid sessionId,
        PlanSnapshot plan, string unit, Guid[] cardIds, CancellationToken token)
    {
        db.Database.SetDbConnection(transaction.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(transaction, token);
        var rows = await db.Cards.Where(c => c.OwnerId == owner && c.ProgramId == plan.Reference.ProgramId &&
            c.SlotId == plan.Reference.SlotId && (c.Decision == "open" || c.Decision == "accepted")).ToArrayAsync(token);
        var selected = rows.Where(c => cardIds.Contains(c.Id)).ToArray();
        if (selected.Length != cardIds.Length || selected.Any(row => row.Decision != "accepted")) return null;
        if (rows.Length == 0) return [];

        var state = await db.States.SingleAsync(s => s.OwnerId == owner, token);
        var targets = new List<AppliedTarget>();
        if (selected.Length != 0)
        {
            if (state.Mode != "adaptive") return null;
            var cards = selected.ToDictionary(row => row.ItemId, row => row.Read());
            // Stale offline starts follow the normal adjustment_changed recovery
            // path. The transaction rolls back without consuming the plan slot.
            if (cards.Values.Any(card => ProgramRules.RequiresPro(card.Options.Strategy)) &&
                !(await access.GetAsync(owner, token)).Pro) return null;
            var context = await evidence.AtStartAsync(transaction, owner, plan, unit,
                cards.Values.Select(c => c.GymId).ToArray(), token);
            foreach (var row in selected)
            {
                var card = cards[row.ItemId];
                if (card.Reference != plan.Reference || card.AcceptedWeight is not decimal weight ||
                    card.Result.Status != "suggest" || !context.Current(state.Mode, card, row.GymRevision))
                    return null;
                targets.Add(new(card.Id, card.ItemId, card.Result.RuleVersion, weight, card.Result.ProposedReps));
            }
        }

        // A start consumes the selected decisions once. Other offers for this
        // occurrence must not reappear after a later cancellation.
        state.Revision++;
        foreach (var row in rows)
        {
            row.ChangedRevision = state.Revision;
            if (cardIds.Contains(row.Id))
            {
                row.SessionId = sessionId;
                row.Decision = "applied";
            }
            else row.Decision = "expired";
        }
        await db.SaveChangesAsync(token);
        return targets.OrderBy(target => Array.IndexOf(cardIds, target.CardId)).ToArray();
    }
}
