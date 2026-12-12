using System.Data;
using System.Security.Cryptography;
using EnixFit.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Social;

internal sealed class SocialService(SocialStore db, ISocialProfiles profiles, SharingService sharing,
    TimeProvider clock) : ISocialService
{
    private IQueryable<SocialLink> Connections(Guid owner) =>
        db.Contacts.Where(row => (row.FirstId == owner || row.SecondId == owner) &&
            !db.States.Any(s => s.Suspended && (s.OwnerId == row.FirstId || s.OwnerId == row.SecondId)));

    // Both participants and the active relationship must still match the grant.
    // A grant ID alone never conveys the right to preview or import a plan.
    private IQueryable<SocialGrant> Visible(Guid owner) =>
        from share in db.Grants
        join contact in Connections(owner) on share.ContactId equals contact.Id
        where contact.Accepted && (
            share.SenderId == contact.FirstId && share.RecipientId == contact.SecondId ||
            share.SenderId == contact.SecondId && share.RecipientId == contact.FirstId)
        select share;

    public async Task<SocialBook> ReadAsync(Guid owner, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        await profiles.JoinAsync(tx.GetDbTransaction(), token);
        var book = await BookAsync(owner, token);
        await tx.CommitAsync(token);
        return book;
    }

    public async Task<SharePreview?> PreviewAsync(Guid owner, Guid id, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var grant = await Visible(owner).AsNoTracking().SingleOrDefaultAsync(row => row.Id == id, token);
        if (grant == null) return null;
        await profiles.JoinAsync(tx.GetDbTransaction(), token);
        var zone = await profiles.ViewerZoneAsync(owner, token);
        var preview = sharing.Preview(owner, grant, zone, clock.GetUtcNow());
        await tx.CommitAsync(token);
        return preview;
    }

    private async Task<SocialBook> BookAsync(Guid owner, CancellationToken token)
    {
        var state = await db.States.AsNoTracking().SingleOrDefaultAsync(row => row.OwnerId == owner, token);
        if (state == null) return new(owner, 0, false, null, [], []);
        if (state.Suspended) return new(owner, state.Revision, false, null, [], []);
        var now = clock.GetUtcNow();
        var invite = await db.Invites.AsNoTracking()
            .Where(i => i.OwnerId == owner && i.Alias != null && i.ExpiresAt > now)
            .Select(i => new SocialInvite(i.Id, i.Alias!, i.ExpiresAt)).SingleOrDefaultAsync(token);
        var links = await Connections(owner).AsNoTracking().OrderBy(row => row.Id).ToArrayAsync(token);
        var accepted = links.Where(row => row.Accepted).Select(row => row.Other(owner)).ToArray();
        var permitted = await db.States.AsNoTracking().Where(s => s.ShowName && accepted.Contains(s.OwnerId))
            .Select(s => s.OwnerId).ToArrayAsync(token);
        var names = await profiles.NamesAsync(permitted, token);
        var contacts = links.Select(row => new SocialContact(row.Id, row.Status(owner),
            row.FirstId == owner ? row.SecondAlias : row.FirstAlias,
            row.FirstId == owner ? row.FirstAlias : row.SecondAlias,
            row.Accepted ? names.GetValueOrDefault(row.Other(owner)) : null)).ToArray();
        var shares = await Visible(owner).AsNoTracking().OrderBy(row => row.Id)
            .Select(row => new SocialShare(row.Id, row.ContactId, row.SenderId == owner, row.Name,
                row.Version, row.RecipientId == owner ? row.CopyId : null)).ToArrayAsync(token);
        return new(owner, state.Revision, state.ShowName, invite, contacts, shares);
    }

    public async Task<(SocialBook Book, int Revision)> ApplyAsync(Guid owner, SocialCommand command,
        CancellationToken token)
    {
        SocialRules.Validate(command);
        var fingerprint = SocialRules.Fingerprint(command);
        // All social writers take one transaction-scoped lock before observing state.
        // READ COMMITTED sees the latest committed revision after waiting for another writer.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, token);
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1162758488, 12)", token);
        if (await db.States.AnyAsync(s => s.OwnerId == owner && s.Suspended, token)) throw Missing();
        await profiles.JoinAsync(tx.GetDbTransaction(), token);
        var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(row =>
            row.OwnerId == owner && row.OperationId == command.OperationId, token);
        if (receipt != null)
        {
            if (!CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint))
                throw new SocialFault(409, "operation_reused");
        }
        else
        {
            var state = await db.States.SingleOrDefaultAsync(row => row.OwnerId == owner, token);
            if ((state?.Revision ?? 0) != command.BaseRevision) throw new SocialFault(409, "stale_revision");
            if (state == null)
            {
                state = new SocialState { OwnerId = owner };
                db.States.Add(state);
            }
            await MutateAsync(state, command, token);
            receipt = new SocialReceipt
            {
                OwnerId = owner,
                OperationId = command.OperationId,
                Revision = ++state.Revision,
                Fingerprint = fingerprint
            };
            db.Operations.Add(receipt);
            await db.SaveChangesAsync(token);
        }
        var book = await BookAsync(owner, token);
        await tx.CommitAsync(token);
        return (book, receipt.Revision);
    }

    private static SocialFault Missing() => new(404, "not_found");

    private Task NotifyAsync(Guid other, CancellationToken token) =>
        db.States.Where(row => row.OwnerId == other)
            .ExecuteUpdateAsync(set => set.SetProperty(row => row.Revision, row => row.Revision + 1), token);

    private async Task MutateAsync(SocialState state, SocialCommand command, CancellationToken token)
    {
        var owner = state.OwnerId;
        var now = clock.GetUtcNow();
        switch (command.Action)
        {
            case "visibility":
                if (state.ShowName == command.ShowName) return;
                state.ShowName = command.ShowName!.Value;
                var ids = Connections(owner).Where(row => row.Accepted)
                    .Select(row => row.FirstId == owner ? row.SecondId : row.FirstId);
                await db.States.Where(row => ids.Contains(row.OwnerId))
                    .ExecuteUpdateAsync(set => set.SetProperty(row => row.Revision, row => row.Revision + 1), token);
                return;
            case "invite":
                await InviteAsync(owner, command, now, token);
                return;
            case "cancelInvite":
                var invite = await db.Invites.SingleOrDefaultAsync(row => row.Id == command.Id &&
                    row.OwnerId == owner && row.Alias != null && row.ExpiresAt > now, token) ?? throw Missing();
                invite.Alias = null;
                return;
            case "claim":
                await ClaimAsync(owner, command, now, token);
                return;
            case "revoke":
            case "import":
                var grant = await Visible(owner).SingleOrDefaultAsync(row => row.Id == command.Id, token)
                    ?? throw Missing();
                if (command.Action == "revoke")
                {
                    if (grant.SenderId != owner) throw Missing();
                    db.Grants.Remove(grant);
                    await NotifyAsync(grant.RecipientId, token);
                    return;
                }
                if (grant.RecipientId != owner) throw Missing();
                grant.CopyId ??= await sharing.ImportAsync(db.Database.CurrentTransaction!.GetDbTransaction(),
                    owner, grant, await profiles.ViewerZoneAsync(owner, token), now, token);
                return;
            default:
                await ChangeContactAsync(owner, command, token);
                return;
        }
    }

    private async Task InviteAsync(Guid owner, SocialCommand command, DateTimeOffset now, CancellationToken token)
    {
        var own = db.Invites.Where(row => row.OwnerId == owner && row.Alias != null);
        if (await own.AnyAsync(row => row.ExpiresAt > now, token)) throw new SocialFault(409, "active_invite");
        var digest = SocialRules.Digest(command.Code!);
        if (await db.Invites.AnyAsync(row => row.Digest == digest, token)) throw Missing();
        // Keep spent digests unique, including after expiry. Retire the alias before reissuing.
        await own.ExecuteUpdateAsync(set => set.SetProperty(row => row.Alias, (string?)null), token);
        db.Invites.Add(new SocialCode
        {
            Id = Guid.NewGuid(),
            OwnerId = owner,
            Digest = digest,
            Alias = command.Alias!.Trim(),
            ExpiresAt = now.AddHours(24)
        });
    }

    private async Task ClaimAsync(Guid owner, SocialCommand command, DateTimeOffset now, CancellationToken token)
    {
        var digest = SocialRules.Digest(command.Code!);
        var invite = await db.Invites.SingleOrDefaultAsync(row => row.Digest == digest && row.OwnerId != owner &&
            row.Alias != null && row.ExpiresAt > now &&
            !db.States.Any(s => s.OwnerId == row.OwnerId && s.Suspended), token) ?? throw Missing();
        var creator = invite.OwnerId;
        var creatorFirst = creator.CompareTo(owner) < 0;
        var first = creatorFirst ? creator : owner;
        var second = creatorFirst ? owner : creator;
        if (await db.Contacts.AnyAsync(row => row.FirstId == first && row.SecondId == second, token)) throw Missing();
        var alias = command.Alias!.Trim();
        db.Contacts.Add(new SocialLink
        {
            Id = Guid.NewGuid(),
            FirstId = first,
            SecondId = second,
            FirstInvited = creatorFirst,
            FirstAlias = creatorFirst ? invite.Alias! : alias,
            SecondAlias = creatorFirst ? alias : invite.Alias!
        });
        invite.Alias = null;
        await NotifyAsync(creator, token);
    }

    private async Task ChangeContactAsync(Guid owner, SocialCommand command, CancellationToken token)
    {
        var link = await Connections(owner).SingleOrDefaultAsync(row => row.Id == command.Id, token) ?? throw Missing();
        var other = link.Other(owner);
        switch (command.Action, link.Status(owner))
        {
            case ("accept", "incoming"):
                link.Accepted = true;
                break;
            case ("cancel", "outgoing"):
            case ("decline", "incoming"):
            case ("remove", "friends"):
                // FK cascade withdraws active grants in both directions. Imported plans are independent.
                db.Contacts.Remove(link);
                break;
            case ("share", "friends"):
                var share = await sharing.IssueAsync(db.Database.CurrentTransaction!.GetDbTransaction(),
                    owner, other, link.Id, command.ProgramId!.Value, command.Version!.Value, token);
                if (await db.Grants.AnyAsync(row => row.ContactId == link.Id && row.SenderId == owner &&
                    row.ProgramId == share.ProgramId && row.Version == share.Version, token))
                    throw new SocialFault(409, "already_shared");
                db.Grants.Add(share);
                break;
            default:
                throw Missing();
        }
        await NotifyAsync(other, token);
    }
}
