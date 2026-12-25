using System.Data.Common;
using System.Text.Json;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

// Coaching discloses only which of the client's copies are still managed.
public interface IAssignedVersions
{
    Task<IReadOnlyDictionary<Guid, int>> ForClientAsync(DbTransaction tx, Guid owner, Guid[] programs,
        CancellationToken token);
}

public interface IPlanBaselines
{
    Task<int> PublishAsync(Guid owner, ProgramView expected, Guid itemId, decimal weight, bool pro,
        CancellationToken token);
}

internal sealed class PlanBaselines(ProgramStore db, IPlanPreview programs, IExerciseLookup lookup, TimeProvider clock)
    : IPlanBaselines
{
    public async Task<int> PublishAsync(Guid owner, ProgramView expected, Guid itemId, decimal weight, bool pro,
        CancellationToken token)
    {
        // Progression owns the transaction and has already locked this user's diary and programs.
        // Read a fresh server plan. The caller supplies only the chosen item and the verified weight.
        if (db.Database.CurrentTransaction == null) throw new ProgramFault(409, "plan_changed");
        var plans = await programs.ReadAsync(owner, [expected.Id], clock.GetUtcNow(), token, includePersonal: true);
        if (!plans.TryGetValue(expected.Id, out var pending) || pending.Personal is not { } current ||
            current.Version != expected.Version || current.Revision != expected.Revision)
            throw new ProgramFault(409, "plan_changed");
        if (pending.RequiresPro && !pro) throw new ProgramFault(403, "feature_required");
        var day = current.Plan.Blocks.SelectMany(b => b.Days).SingleOrDefault(d => d.Items.Any(i => i.Id == itemId));
        if (day == null || current.Plan.Mode == "fixed" &&
            !current.Slots.Any(s => s.DayId == day.Id && s.Status == "pending"))
            throw new ProgramFault(409, "plan_changed");

        var item = day.Items.Single(i => i.Id == itemId);
        var working = item.Sets.Where(g => g.Kind == "work").ToArray();
        if (working.Length == 0 || working.Any(g => g.Weight is not > 0 || g.Weight >= weight))
            throw new ProgramFault(409, "plan_changed");
        var plan = current.Plan with
        {
            Blocks = current.Plan.Blocks.Select(block => block with
            {
                Days = block.Days.Select(d => d.Id != day.Id ? d : d with
                {
                    Items = d.Items.Select(i => i.Id != itemId ? i : i with
                    {
                        Sets = i.Sets.Select(g => g.Kind == "work" ? g with { Weight = weight } : g).ToArray()
                    }).ToArray()
                }).ToArray()
            }).ToArray()
        };
        if (!ProgramRules.ValidPlan(plan)) throw new ProgramFault(409, "plan_changed");
        var items = plan.Blocks.SelectMany(b => b.Days).SelectMany(d => d.Items).ToArray();
        await ProgramRules.CheckExercisesAsync(lookup, owner, items, token);
        var row = await db.Programs.SingleAsync(p => p.OwnerId == owner && p.Id == current.Id, token);
        row.Version++;
        row.Revision++;
        db.Versions.Add(new ProgramVersion
        {
            OwnerId = owner,
            ProgramId = row.Id,
            Number = row.Version,
            Plan = JsonSerializer.Serialize(plan, JsonSerializerOptions.Web)
        });
        // Slot IDs, moved dates, past cycles and existing launch snapshots are untouched.
        await db.SaveChangesAsync(token);
        return row.Version;
    }
}
