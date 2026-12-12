using System.Data.Common;
using System.Text.Json;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

// This is the entire transferable snapshot. It has no reference to a user, source program,
// performed sessions, slot dates, or progression decisions.
public sealed record SharedPlan(ProgramPlan Plan, PlanExerciseName[] Exercises)
{
    public ProgramPlan ForViewer(string timeZone, DateTimeOffset now)
    {
        var local = Plan with { TimeZone = timeZone };
        if (!ProgramRules.ValidPlan(local)) throw new ProgramFault(409, "stale_program");
        return local with { StartOn = ProgramSchedule.Today(local, now) };
    }
}

public interface ISharingPrograms
{
    Task<SharedPlan> FreezeAsync(DbTransaction transaction, Guid owner, Guid programId, int version,
        CancellationToken token);
    Task<Guid> ImportAsync(DbTransaction transaction, Guid recipient, SharedPlan snapshot, string timeZone,
        DateTimeOffset now, CancellationToken token);
}

internal sealed class SharingPrograms(ProgramStore db, IPlanPreview programs, IGymEvidence exercises,
    IExerciseLookup lookup) : ISharingPrograms
{
    // Sharing is stricter than personal publication. This filter applies to both the primary
    // exercise and its alternative before ProgramRules materializes any translated names.
    private sealed class EditorialOnly(IExerciseLookup source) : IExerciseLookup
    {
        public async Task<IReadOnlyDictionary<Guid, Exercise>> ForOwnerAsync(Guid ownerId,
            IReadOnlyCollection<Guid> exerciseIds, CancellationToken token)
        {
            var matches = await source.ForOwnerAsync(ownerId, exerciseIds, token);
            if (exerciseIds.Any(id => !matches.TryGetValue(id, out var item) || item.Custom))
                throw new ProgramFault(409, "private_exercise");
            return matches;
        }
    }

    private async Task JoinAsync(DbTransaction transaction, Guid owner, CancellationToken token)
    {
        // The Social transaction owns the connection, the commit, and the command receipt.
        // Use the ordinary Programs owner lock for both issuing and importing a snapshot.
        await programs.JoinAsync(transaction, owner, true, token);
        await exercises.JoinAsync(transaction, token);
    }

    private Task<PlanExerciseName[]> CheckAsync(Guid owner, ProgramPlan plan, CancellationToken token)
    {
        if (!ProgramRules.ValidPlan(plan)) throw new ProgramFault(409, "stale_program");
        var items = plan.Blocks.SelectMany(block => block.Days).SelectMany(day => day.Items).ToArray();
        return ProgramRules.CheckExercisesAsync(new EditorialOnly(lookup), owner, items, token);
    }

    public async Task<SharedPlan> FreezeAsync(DbTransaction transaction, Guid owner, Guid programId,
        int version, CancellationToken token)
    {
        await JoinAsync(transaction, owner, token);
        var source = await db.Current(owner).AsNoTracking().Where(p => p.Row.Id == programId)
            .Select(p => p.Version).SingleOrDefaultAsync(token) ?? throw new ProgramFault(404, "not_found");
        if (source.Number != version) throw new ProgramFault(409, "stale_program");
        var plan = source.ReadPlan();
        var names = await CheckAsync(owner, plan, token);

        // Explicit projection: adding a private field to a future version of a personal plan
        // must not automatically opt it into sharing. Stable IDs belong only to this grant.
        static PlanGoal Goal(PlanGoal g) => new(Guid.NewGuid(), g.Kind, g.Weight, g.RepsMin, g.RepsMax, g.Rir, g.Rpe);
        static PlanItem Item(PlanItem i) => new(Guid.NewGuid(), i.ExerciseId, i.AlternativeId,
            i.Strategy, i.Group, i.RestSeconds, i.Sets.Select(Goal).ToArray());
        static PlanDay Day(PlanDay d) => new(Guid.NewGuid(), d.Name, d.Weekday, d.Items.Select(Item).ToArray());
        static PlanBlock Block(PlanBlock b) => new(Guid.NewGuid(), b.Name, [.. b.Priorities],
            b.Weeks.Select(w => new PlanWeek(w.WeightDeltaPct, w.Deload)).ToArray(), b.Days.Select(Day).ToArray());
        var frozen = new ProgramPlan(plan.Name, plan.Mode, new(1970, 1, 1), "UTC", plan.Unit,
            plan.Blocks.Select(Block).ToArray());
        return new(frozen, names);
    }

    public async Task<Guid> ImportAsync(DbTransaction transaction, Guid recipient, SharedPlan snapshot,
        string timeZone, DateTimeOffset now, CancellationToken token)
    {
        await JoinAsync(transaction, recipient, token);
        var local = snapshot.ForViewer(timeZone, now);
        var plan = ProgramRules.Copy(local, local.StartOn);
        await CheckAsync(recipient, plan, token);
        var row = new ProgramRow { OwnerId = recipient, Id = Guid.NewGuid(), Revision = 1, Version = 1 };
        var slots = ProgramSchedule.Publish(row, null, plan, now);
        db.Programs.Add(row);
        db.Versions.Add(new ProgramVersion
        {
            OwnerId = recipient,
            ProgramId = row.Id,
            Number = row.Version,
            Plan = JsonSerializer.Serialize(plan, JsonSerializerOptions.Web)
        });
        ProgramSchedule.Store(db, row, plan, slots);
        await db.SaveChangesAsync(token);
        return row.Id;
    }
}
