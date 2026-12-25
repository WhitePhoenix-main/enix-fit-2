using System.Data;
using System.Data.Common;
using System.Text.Json;
using EnixFit.Billing;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using static EnixFit.Coaching.CoachingRules;

namespace EnixFit.Coaching;

internal sealed partial class CoachingService(CoachingStore db, IViewerZone zone, ISharingPrograms transfers,
    ICoachPlans plans, ICoachWorkouts workouts, TimeProvider clock, IEntitlements access) : ICoachingService
{
    private DbTransaction Transaction => db.Database.CurrentTransaction!.GetDbTransaction();

    private async Task RequireTrainerAsync(Guid owner, CancellationToken token)
    {
        if (!(await access.GetAsync(owner, token)).Trainer) throw new CoachingFault(403, "feature_required");
    }

    private IQueryable<CoachingLink> Links(Guid owner) =>
        db.Links.Where(link => (link.FirstId == owner || link.SecondId == owner) &&
            !db.States.Any(s => s.Suspended && (s.OwnerId == link.FirstId || s.OwnerId == link.SecondId)));

    private IQueryable<NoticeRow> Notices(Guid owner) =>
        from n in db.Notices
        join link in Links(owner) on n.LinkId equals link.Id
        where n.RecipientId == owner && (n.Kind == "request" ? !link.Accepted : link.Accepted)
            && (n.Kind != "comment" || link.Feedback && link.Results)
        select n;

    public async Task<CoachBook> ReadAsync(Guid owner, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var book = await BookAsync(owner, token);
        await tx.CommitAsync(token);
        return book;
    }

    private Task<int> RevisionAsync(Guid owner, CancellationToken token) =>
        db.States.Where(row => row.OwnerId == owner).Select(row => row.Revision).SingleOrDefaultAsync(token);

    private async Task<CoachBook> BookAsync(Guid owner, CancellationToken token)
    {
        var revision = await RevisionAsync(owner, token);
        if (revision == 0 || await db.States.AnyAsync(s => s.OwnerId == owner && s.Suspended, token))
            return new(owner, revision, null, [], []);
        var now = clock.GetUtcNow();
        var invite = await db.Invites.AsNoTracking()
            .Where(i => i.OwnerId == owner && i.Alias != null && i.ExpiresAt > now)
            .Select(i => new CoachInvite(i.Id, i.Alias!, i.ExpiresAt)).SingleOrDefaultAsync(token);
        var links = await Links(owner).AsNoTracking().OrderBy(row => row.Id).ToArrayAsync(token);
        var trainer = (await access.GetAsync(owner, token)).Trainer;
        var visible = links.Where(l => trainer || l.ClientId == owner).Select(l => l.Id).ToArray();
        var notices = await Notices(owner).Where(n => visible.Contains(n.LinkId)).AsNoTracking()
            .OrderByDescending(n => n.At).ThenBy(n => n.Id)
            .Select(n => new CoachNotice(n.Id, n.LinkId, n.Kind, n.At, n.Seen)).ToArrayAsync(token);
        // Keep only enough of an old trainer relationship to decline or revoke it.
        var views = links.Select(l => !trainer && owner == l.CoachId
            ? l.View(owner) with { Alias = "", Feedback = false, Results = false, SetDetails = false }
            : l.View(owner)).ToArray();
        return new(owner, revision, invite, views, notices);
    }

    private sealed record ChangeSet(CoachEdit Edit, PlanGoal Previous);

    private static T Decode<T>(string data) where T : class =>
        JsonSerializer.Deserialize<T>(data, JsonSerializerOptions.Web) ?? throw Missing();

    private static CoachProposal Proposal(ProposalRow row, CoachSlot[] upcoming)
    {
        var (edit, previous) = Decode<ChangeSet>(row.Payload);
        var current = upcoming.Any(slot => slot.AssignmentId == row.AssignmentId && slot.SlotId == edit.SlotId
            && slot.ProgramRevision == edit.ProgramRevision && slot.Day.Items.Any(item => item.Sets.Contains(previous)));
        return new(row.Id, row.AssignmentId, edit, previous, !current);
    }

    private async Task<string> ZoneAsync(Guid viewer, CancellationToken token)
    {
        await zone.JoinAsync(Transaction, token);
        return await zone.ViewerZoneAsync(viewer, token);
    }

    public async Task<CoachSetDetails?> SetsAsync(Guid owner, Guid id, Guid workoutId, int revision,
        int accessRevision, CancellationToken token)
    {
        if (revision < 1 || accessRevision < 1 || !(await access.GetAsync(owner, token)).Trainer)
            return null;

        // A room is a summary, never proof of current permission. Recheck the grant and
        // both accounts after projecting the facts, with a fresh read-committed snapshot.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, token);
        var grants = Links(owner).AsNoTracking().Where(l => l.Id == id && l.Accepted && l.Results && l.SetDetails
            && l.FirstCoaches == (l.FirstId == owner)
            && db.States.Any(s => s.OwnerId == owner && s.Revision == accessRevision));
        var link = await grants.SingleOrDefaultAsync(token);
        if (link == null) return null;
        var scopes = await db.Assignments.AsNoTracking().Where(a => a.LinkId == id && a.CopyId != null)
            .Select(a => new CoachPlanScope(a.Id, a.CopyId!.Value, a.ManagedVersion)).ToArrayAsync(token);
        var facts = await workouts.ReadSetsAsync(Transaction, link.ClientId, scopes, workoutId, revision, token);
        if (facts == null || !(await access.GetAsync(owner, token)).Trainer || !await grants.AnyAsync(token))
            return null;
        await tx.CommitAsync(token);
        return new(owner, id, accessRevision, workoutId, revision, facts.AssignmentId, facts.Unit, facts.Sets);
    }

    public async Task<CoachRoom?> RoomAsync(Guid owner, Guid id, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var link = await Links(owner).AsNoTracking().SingleOrDefaultAsync(l => l.Id == id && l.Accepted, token);
        if (link == null) return null;
        if (owner == link.CoachId) await RequireTrainerAsync(owner, token);
        var now = clock.GetUtcNow();
        var revision = await RevisionAsync(owner, token);
        var rows = await db.Assignments.AsNoTracking().Where(a => a.LinkId == id)
            .OrderBy(a => a.Id).ToArrayAsync(token);
        if (rows.Length == 0) return new(owner, revision, link.View(owner), [], [], [], [], []);
        var local = await ZoneAsync(owner, token);
        CoachAssignment[] assignments;
        try
        {
            assignments = rows.Select(a =>
            {
                var snapshot = Decode<SharedPlan>(a.Snapshot);
                return new CoachAssignment(a.Id, snapshot.Plan.Name, a.Version,
                    owner == link.ClientId ? a.CopyId : null, a.CopyId != null, snapshot.ForViewer(local, now),
                    snapshot.Exercises);
            }).ToArray();
        }
        catch (ProgramFault)
        {
            throw Missing();
        }

        // Only a copy explicitly taken through this link may enter the two projections.
        var scopes = rows.Where(a => a.CopyId != null).Select(a => a.Scope()).ToArray();
        var client = link.ClientId;
        await plans.JoinAsync(Transaction, client, false, token);
        var upcoming = await plans.UpcomingAsync(client, scopes, now, token);
        var assigned = scopes.Select(s => s.AssignmentId).ToArray();
        var proposals = await db.Proposals.AsNoTracking().Where(p => assigned.Contains(p.AssignmentId))
            .OrderBy(p => p.Id).ToArrayAsync(token);
        var visible = link.Results && scopes.Length > 0
            ? await workouts.ReadAsync(Transaction, client, scopes, false, token) : [];
        var sessionIds = visible.Select(w => w.Id).ToArray();
        var messages = link.Feedback && sessionIds.Length > 0
            ? await db.Messages.AsNoTracking().Where(m => m.LinkId == id && sessionIds.Contains(m.WorkoutId))
                .OrderBy(m => m.At).ThenBy(m => m.Id)
                .Select(m => new CoachMessage(m.Id, m.WorkoutId, m.ByCoach, m.Text, m.At)).ToArrayAsync(token)
            : [];
        if (owner == link.CoachId) await RequireTrainerAsync(owner, token);
        await tx.CommitAsync(token);
        return new(owner, revision, link.View(owner), assignments, visible, messages, upcoming,
            proposals.Select(p => Proposal(p, upcoming)).ToArray());
    }
}
