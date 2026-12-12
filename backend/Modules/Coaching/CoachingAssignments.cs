using System.Text.Json;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using static EnixFit.Coaching.CoachingRules;

namespace EnixFit.Coaching;

internal sealed partial class CoachingService
{
    // All operations below use the transaction and role checks in CoachingCommands.
    // The coach can deliver a snapshot and propose a change, never take or approve it.
    private async Task<bool> ChangeAssignmentAsync(CoachingLink link, CoachCommand c, DateTimeOffset now,
        CancellationToken token)
    {
        var assigned = db.Assignments.Where(a => a.LinkId == link.Id);
        switch (c.Action)
        {
            case "assign":
                var snapshot = await transfers.FreezeAsync(Transaction, link.CoachId, c.ProgramId!.Value,
                    c.Version!.Value, token);
                if (await assigned.AnyAsync(a => a.ProgramId == c.ProgramId && a.Version == c.Version, token))
                    throw Conflict("already_assigned");
                db.Assignments.Add(new AssignmentRow
                {
                    Id = Guid.NewGuid(),
                    LinkId = link.Id,
                    ProgramId = c.ProgramId.Value,
                    Version = c.Version.Value,
                    Snapshot = JsonSerializer.Serialize(snapshot, JsonSerializerOptions.Web)
                });
                Notify(link.Id, link.ClientId, "assigned", now);
                return true;
            case "take":
                var offer = await assigned.SingleOrDefaultAsync(a => a.Id == c.Id, token) ?? throw Missing();
                if (offer.CopyId != null) return false;
                var zoneId = await ZoneAsync(link.ClientId, token);
                offer.CopyId = await transfers.ImportAsync(Transaction, link.ClientId, Decode<SharedPlan>(offer.Snapshot),
                    zoneId, now, token);
                offer.ManagedVersion = 1;
                Notify(link.Id, link.CoachId, "taken", now);
                return true;
            case "propose":
                var target = await assigned.SingleOrDefaultAsync(a => a.Id == c.Id && a.CopyId != null, token)
                    ?? throw Missing();
                if (await db.Proposals.AnyAsync(p => p.AssignmentId == target.Id, token))
                    throw Conflict("pending_proposal");
                await plans.JoinAsync(Transaction, link.ClientId, true, token);
                var previous = await plans.CheckAsync(link.ClientId, target.Scope(), c.Edit!, clock.GetUtcNow(), token);
                var proposal = new ProposalRow
                {
                    Id = Guid.NewGuid(),
                    AssignmentId = target.Id,
                    Payload = JsonSerializer.Serialize(new ChangeSet(c.Edit!, previous), JsonSerializerOptions.Web)
                };
                db.Proposals.Add(proposal);
                Notify(link.Id, link.ClientId, "proposed", now, proposal.Id);
                return true;
            case "approve" or "reject" or "withdraw":
                var pending = await (from p in db.Proposals
                                     join a in assigned on p.AssignmentId equals a.Id
                                     where p.Id == c.Id && a.CopyId != null
                                     select new { Proposal = p, Assignment = a }).SingleOrDefaultAsync(token)
                    ?? throw Missing();
                if (c.Action == "approve")
                {
                    var (edit, prior) = Decode<ChangeSet>(pending.Proposal.Payload);
                    await plans.JoinAsync(Transaction, link.ClientId, true, token);
                    pending.Assignment.ManagedVersion = await plans.ApproveAsync(link.ClientId,
                        pending.Assignment.Scope(), edit, prior, clock.GetUtcNow(), token);
                }
                await db.Notices.Where(n => n.ProposalId == pending.Proposal.Id).ExecuteDeleteAsync(token);
                db.Proposals.Remove(pending.Proposal);
                if (c.Action != "withdraw")
                    Notify(link.Id, link.CoachId, c.Action == "approve" ? "approved" : "rejected", now);
                return true;
            default:
                throw Missing();
        }
    }
}
