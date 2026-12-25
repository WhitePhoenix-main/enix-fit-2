using System.Data;
using System.Security.Cryptography;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using static EnixFit.Coaching.CoachingRules;

namespace EnixFit.Coaching;

internal sealed partial class CoachingService
{
    public async Task<(CoachBook Book, int Revision)> ApplyAsync(Guid owner, CoachCommand command,
        CancellationToken token)
    {
        Validate(command);
        var hash = Fingerprint(command);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, token);
        // Serialize consent changes and both participants' writes before checking the revision.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1162758488, 13)", token);
        if (await db.States.AnyAsync(s => s.OwnerId == owner && s.Suspended, token)) throw Missing();
        var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(r =>
            r.OwnerId == owner && r.OperationId == command.OperationId, token);
        bool needsTrainer;
        if (receipt != null)
        {
            // A retry can never revive a grant. Only terminal operations can outlive a link.
            needsTrainer = receipt.Action == "invite";
            if (receipt.LinkId is Guid id)
            {
                var existing = await Links(owner).AsNoTracking().SingleOrDefaultAsync(link => link.Id == id &&
                    (receipt.Action != "comment" || link.Feedback && link.Results), token) ?? throw Missing();
                needsTrainer = existing.CoachId == owner;
            }
            if (needsTrainer) await RequireTrainerAsync(owner, token);
            if (!CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, hash))
                throw Conflict("operation_reused");
        }
        else
        {
            var link = await AuthorizedLinkAsync(owner, command, token);
            needsTrainer = command.Action == "invite" ||
                link?.CoachId == owner && command.Action is not ("decline" or "revoke");
            if (needsTrainer) await RequireTrainerAsync(owner, token);
            var state = await db.States.SingleOrDefaultAsync(s => s.OwnerId == owner, token);
            if ((state?.Revision ?? 0) != command.BaseRevision) throw Conflict("stale_revision");
            if (state == null)
            {
                state = new CoachState { OwnerId = owner };
                db.States.Add(state);
            }

            var now = clock.GetUtcNow();
            Guid? linkId;
            try
            {
                linkId = await MutateAsync(owner, link, command, now, token);
            }
            catch (ProgramFault fault)
            {
                throw new CoachingFault(fault.Status, fault.Code);
            }
            receipt = new CoachReceipt
            {
                OwnerId = owner,
                OperationId = command.OperationId,
                Action = command.Action,
                LinkId = linkId,
                At = now,
                Fingerprint = hash,
                Revision = ++state.Revision
            };
            db.Operations.Add(receipt);
            await db.SaveChangesAsync(token);
        }
        var book = await BookAsync(owner, token);
        if (needsTrainer) await RequireTrainerAsync(owner, token);
        await tx.CommitAsync(token);
        return (book, receipt.Revision);
    }

    // Resolve child IDs through the viewer's own relationship. This check precedes the
    // revision check so the next edit from a revoked room gets 404 even with a stale form.
    private async Task<CoachingLink?> AuthorizedLinkAsync(Guid owner, CoachCommand command, CancellationToken token)
    {
        if (command.Action is "invite" or "claim" or "cancelInvite") return null;
        var id = command.Id!.Value;
        var links = Links(owner);
        var query = command.Action switch
        {
            "seen" => from n in Notices(owner) join l in links on n.LinkId equals l.Id where n.Id == id select l,
            "take" or "propose" => from a in db.Assignments
                                   join l in links on a.LinkId equals l.Id
                                   where a.Id == id
                                   select l,
            "approve" or "reject" or "withdraw" =>
                from p in db.Proposals
                join a in db.Assignments on p.AssignmentId equals a.Id
                join l in links on a.LinkId equals l.Id
                where p.Id == id
                select l,
            _ => links.Where(l => l.Id == id)
        };
        var link = await query.SingleOrDefaultAsync(token) ?? throw Missing();
        var coach = owner == link.CoachId;
        var allowed = command.Action switch
        {
            "accept" or "decline" => !link.Accepted && coach,
            "cancel" => !link.Accepted && !coach,
            "assign" or "propose" or "withdraw" => link.Accepted && coach,
            "take" or "approve" or "reject" or "permissions" => link.Accepted && !coach,
            "revoke" => link.Accepted,
            "comment" => link.Accepted && link.Results && link.Feedback,
            "seen" => true,
            _ => false
        };
        return allowed ? link : throw Missing();
    }

    private Task AdvanceAsync(Guid other, CancellationToken token) =>
        db.States.Where(row => row.OwnerId == other)
            .ExecuteUpdateAsync(set => set.SetProperty(row => row.Revision, row => row.Revision + 1), token);

    private void Notify(Guid linkId, Guid recipient, string kind, DateTimeOffset now, Guid? proposalId = null) =>
        db.Notices.Add(new NoticeRow
        {
            Id = Guid.NewGuid(),
            LinkId = linkId,
            RecipientId = recipient,
            Kind = kind,
            At = now,
            ProposalId = proposalId
        });

    private async Task<Guid?> MutateAsync(Guid owner, CoachingLink? target, CoachCommand c, DateTimeOffset now,
        CancellationToken token)
    {
        switch (c.Action)
        {
            case "invite":
                await InviteAsync(owner, c, now, token);
                return null;
            case "cancelInvite":
                var code = await db.Invites.SingleOrDefaultAsync(i => i.Id == c.Id && i.OwnerId == owner &&
                    i.Alias != null && i.ExpiresAt > now, token) ?? throw Missing();
                code.Alias = null;
                return null;
            case "claim":
                return await ClaimAsync(owner, c, now, token);
        }

        var link = target ?? throw Missing();
        var other = link.Other(owner);
        switch (c.Action)
        {
            case "decline" or "cancel" or "revoke":
                db.Links.Remove(link);
                await AdvanceAsync(other, token);
                return null;
            case "seen":
                var notice = await Notices(owner).SingleAsync(n => n.Id == c.Id, token);
                notice.Seen = true;
                return link.Id;
            case "accept":
                link.Accepted = true;
                await db.Notices.Where(n => n.LinkId == link.Id && n.Kind == "request").ExecuteDeleteAsync(token);
                Notify(link.Id, other, "accepted", now);
                break;
            case "permissions":
                // Legacy clients can revoke by editing permissions. They cannot silently renew access.
                var details = c.SetDetails == true;
                if (link.Results == c.Results && link.Feedback == c.Feedback && link.SetDetails == details)
                    return link.Id;
                link.SetDetails = details;
                link.Results = c.Results!.Value;
                link.Feedback = c.Feedback!.Value;
                if (!link.Feedback)
                    await db.Notices.Where(n => n.LinkId == link.Id && n.Kind == "comment").ExecuteDeleteAsync(token);
                Notify(link.Id, other, "permissions", now);
                break;
            case "comment":
                await CommentAsync(link, owner, c, now, token);
                Notify(link.Id, other, "comment", now);
                break;
            default:
                if (!await ChangeAssignmentAsync(link, c, now, token)) return link.Id;
                break;
        }
        await AdvanceAsync(other, token);
        return link.Id;
    }

    private async Task InviteAsync(Guid owner, CoachCommand command, DateTimeOffset now, CancellationToken token)
    {
        var existing = db.Invites.Where(i => i.OwnerId == owner && i.Alias != null);
        if (await existing.AnyAsync(i => i.ExpiresAt > now, token)) throw Conflict("active_invite");
        var digest = Digest(command.Code!);
        if (await db.Invites.AnyAsync(i => i.Digest == digest, token)) throw Missing();
        await existing.ExecuteUpdateAsync(set => set.SetProperty(row => row.Alias, (string?)null), token);
        db.Invites.Add(new CoachCode
        {
            Id = Guid.NewGuid(),
            OwnerId = owner,
            Alias = command.Alias!.Trim(),
            Digest = digest,
            ExpiresAt = now.AddHours(24)
        });
    }

    private async Task<Guid> ClaimAsync(Guid owner, CoachCommand c, DateTimeOffset now, CancellationToken token)
    {
        var digest = Digest(c.Code!);
        var code = await db.Invites.SingleOrDefaultAsync(i => i.OwnerId != owner && i.Digest == digest &&
            i.Alias != null && i.ExpiresAt > now &&
            !db.States.Any(s => s.OwnerId == i.OwnerId && s.Suspended), token) ?? throw Missing();
        var coach = code.OwnerId;
        if (!(await access.GetAsync(coach, token)).Trainer) throw Missing();
        if (await Links(owner).AnyAsync(l => l.FirstId == coach || l.SecondId == coach, token)) throw Missing();
        var first = coach.CompareTo(owner) < 0;
        var link = new CoachingLink
        {
            Id = Guid.NewGuid(),
            FirstCoaches = first,
            FirstId = first ? coach : owner,
            SecondId = first ? owner : coach,
            CoachAlias = code.Alias!,
            ClientAlias = c.Alias!.Trim(),
            Results = c.Results!.Value,
            Feedback = c.Feedback!.Value
        };
        code.Alias = null;
        db.Links.Add(link);
        Notify(link.Id, coach, "request", now);
        await AdvanceAsync(coach, token);
        return link.Id;
    }

    private async Task CommentAsync(CoachingLink link, Guid owner, CoachCommand c, DateTimeOffset now,
        CancellationToken token)
    {
        var rows = await db.Assignments.AsNoTracking().Where(a => a.LinkId == link.Id && a.CopyId != null)
            .Select(a => new CoachPlanScope(a.Id, a.CopyId!.Value, a.ManagedVersion)).ToArrayAsync(token);
        var visible = await workouts.ReadAsync(Transaction, link.ClientId, rows, true, token);
        var workout = visible.SingleOrDefault(w => w.Id == c.WorkoutId) ?? throw Missing();
        if (workout.Revision != c.Version) throw Conflict("stale_workout");
        db.Messages.Add(new MessageRow
        {
            Id = Guid.NewGuid(),
            LinkId = link.Id,
            ByCoach = owner == link.CoachId,
            WorkoutId = workout.Id,
            Text = c.Text!.Trim(),
            At = now
        });
    }
}
