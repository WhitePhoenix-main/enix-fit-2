using System.Security.Cryptography;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Progression;

// Each calculation has its own immutable inputs. No clock, stored mode or random tie-breakers.
public sealed partial class PlannerRules
{
    private const string Version = "ENIX-PLAN-02";
    private const int SetupSeconds = 300;
    private readonly PlannerRequest request;
    private readonly Dictionary<Guid, Exercise> byId;
    private readonly HashSet<string> gear;
    private readonly HashSet<Guid> preferred;
    private readonly Exercise[] eligible;
    private readonly bool hasBeginnerCableOption;
    private readonly Dictionary<Guid, List<Guid>> evidence = [];
    private readonly int historyCount;

    public static PlannerPreview Build(Guid owner, PlannerRequest request, Exercise[] catalog, Gym? gym,
        WorkoutSession[] history, ProgramView? program)
    {
        var rules = new PlannerRules(request, catalog, gym, history);
        var patches = program == null ? [] : rules.Propose(program);
        var selected = request.SelectedIds.ToHashSet(StringComparer.Ordinal);
        if (selected.Count != request.SelectedIds.Length || !selected.IsSubsetOf(patches.Select(p => p.Id)))
            throw new EngineFault(400, "invalid_selection");
        var plan = program == null ? rules.Generate(owner) : Apply(program.Plan, patches, selected);
        return rules.Inspect(owner, plan, program, patches);
    }

    private PlannerRules(PlannerRequest request, Exercise[] catalog, Gym? gym, WorkoutSession[] history)
    {
        this.request = request;
        byId = catalog.ToDictionary(e => e.Id);
        gear = (gym?.Items.Select(i => i.Equipment) ?? request.Equipment).ToHashSet(StringComparer.Ordinal);
        gear.Add("none");
        preferred = request.PreferredIds.ToHashSet();
        eligible = catalog.Where(e => Problem(e.Id) == null).OrderBy(e => e.Id).ToArray();
        hasBeginnerCableOption = request.Experience == "new" &&
            eligible.Any(e => e.Movement == "verticalPull" && e.Equipment.Contains("cable"));
        var recent = history.Where(s => s.Status == "completed" && s.FinishedAt != null)
            .OrderByDescending(s => s.FinishedAt).ThenByDescending(s => s.Id).Take(50).ToArray();
        historyCount = recent.Length;
        foreach (var session in recent)
        {
            var matched = new HashSet<Guid>();
            foreach (var entry in session.Data.Entries)
            {
                if (!entry.Sets.Any(s => s.Done && s.Kind == "work") ||
                    !byId.TryGetValue(entry.ExerciseId, out var exercise) || Problem(exercise.Id) != null)
                    continue;
                var snapshot = session.Snapshots.FirstOrDefault(s => s.EntryId == entry.Id);
                if (snapshot == null || snapshot.ExerciseId != exercise.Id || snapshot.Version != exercise.Version ||
                    snapshot.Load != exercise.Load || !exercise.Equipment.ToHashSet().SetEquals(snapshot.Equipment) ||
                    !matched.Add(exercise.Id)) continue;
                if (!evidence.TryGetValue(exercise.Id, out var ids)) evidence[exercise.Id] = ids = [];
                ids.Add(session.Id);
            }
        }
    }

    private int Budget => request.Minutes * 60;
    private int Familiarity(Exercise exercise) => evidence.GetValueOrDefault(exercise.Id)?.Count ?? 0;
    private static int Cost(int count, int rest) => 60 + 45 * count + (count - 1) * rest;
    private static int Cost(PlanItem item) => Cost(item.Sets.Length, item.RestSeconds);

    private static string? Pattern(string movement) => movement switch
    {
        "squat" or "hinge" => movement,
        "horizontalPush" or "press" => "push",
        "horizontalPull" or "verticalPull" or "pull" => "pull",
        _ => null
    };

    // Cover the basic movement patterns before a second direction of pull.
    // The generic pull key predates the direction labels and promises neither one.
    private static int CoverageGain(Exercise exercise, HashSet<string> movements)
    {
        if (Pattern(exercise.Movement) is not { } pattern) return 0;
        if (!movements.Any(movement => Pattern(movement) == pattern)) return 2;
        return exercise.Movement is "horizontalPull" or "verticalPull" &&
            !movements.Contains(exercise.Movement) ? 1 : 0;
    }

    private bool DeferPullUp(Exercise exercise) => hasBeginnerCableOption && exercise.Movement == "verticalPull" &&
        exercise.Load == "bodyweight" && exercise.Equipment.Contains("pullupBar") &&
        !preferred.Contains(exercise.Id) && Familiarity(exercise) == 0;

    private string? Problem(Guid id)
    {
        if (!byId.TryGetValue(id, out var exercise) || request.ExcludedIds.Contains(id) ||
            request.ExcludedMovements.Contains(exercise.Movement) ||
            (Pattern(exercise.Movement) == "pull" && request.ExcludedMovements.Contains("pull"))) return "excluded";
        return exercise.Equipment.All(gear.Contains) ? null : "equipment";
    }

    private static Guid StableId(string kind, Guid parent, int ordinal = 0, Guid? exercise = null)
    {
        var bytes = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
            new { Version, kind, parent, ordinal, exercise }));
        bytes[6] = (byte)((bytes[6] & 15) | 0x80);
        bytes[8] = (byte)((bytes[8] & 63) | 0x80);
        return new Guid(bytes.AsSpan(0, 16), bigEndian: true);
    }

    // Validate the actual selection, not the hypothetical result of applying every suggestion.
    private PlannerPreview Inspect(Guid owner, ProgramPlan plan, ProgramView? original, PlannerPatch[] patches)
    {
        var issues = new List<PlannerIssue>();
        var days = new List<PlannerDay>();
        var used = new HashSet<Guid>();
        var movements = new HashSet<string>();
        var covered = new HashSet<string>();
        var retained = original?.Plan.Blocks.SelectMany(b => b.Days).SelectMany(d => d.Items)
            .Select(i => i.Id).ToHashSet() ?? [];
        foreach (var id in preferred.Order())
        {
            if (Problem(id) is { } problem)
                issues.Add(new(problem == "excluded" ? "preferredExcluded" : "preferredEquipment",
                    true, null, null, id, null));
        }
        if (eligible.Length == 0) issues.Add(new("noExercise", true, null, null, null, null));
        foreach (var block in plan.Blocks)
        {
            foreach (var day in block.Days)
            {
                var picks = new List<PlannerPick>();
                int seconds = day.Items.Length > 0 ? SetupSeconds + day.Items.Sum(Cost)
                    : eligible.Length > 0 ? SetupSeconds + Cost(SetCount, Rest) : 0;
                if (seconds > Budget) issues.Add(new("time", true, day.Id, null, null, null));
                var seen = new HashSet<Guid>();
                var today = new HashSet<string>();
                foreach (var item in day.Items)
                {
                    var problem = Problem(item.ExerciseId);
                    if (problem != null)
                        issues.Add(new(problem, true, day.Id, item.Id, item.ExerciseId, null));
                    if (!seen.Add(item.ExerciseId))
                        issues.Add(new("duplicate", true, day.Id, item.Id, item.ExerciseId, null));
                    if (item.AlternativeId is { } alt && Problem(alt) != null)
                        issues.Add(new("alternative", true, day.Id, item.Id, alt, null));

                    var reasons = new List<string> { retained.Contains(item.Id) ? "existing" : "template" };
                    var sources = evidence.GetValueOrDefault(item.ExerciseId);
                    if (sources != null) reasons.Add("familiar");
                    if (preferred.Contains(item.ExerciseId)) reasons.Add("preferred");
                    if (byId.TryGetValue(item.ExerciseId, out var exercise))
                    {
                        if (exercise.Primary.Any(request.Priorities.Contains)) reasons.Add("priority");
                        if (today.Add(exercise.Movement)) reasons.Add("variety");
                        if (problem == null)
                        {
                            used.Add(exercise.Id);
                            movements.Add(exercise.Movement);
                            covered.UnionWith(exercise.Primary);
                        }
                    }
                    picks.Add(new(item.Id, item.ExerciseId, reasons.ToArray(), sources?.ToArray() ?? []));
                }
                days.Add(new(block.Id, day.Id, seconds, picks.ToArray()));
            }
        }
        foreach (var muscle in request.Priorities.Except(covered))
            issues.Add(new("priority", true, null, null, null, muscle));
        foreach (var id in preferred.Except(used).Where(id => Problem(id) == null).Order())
            issues.Add(new("preferredMissing", false, null, null, id, null));
        if (!movements.Any(m => Pattern(m) == "pull")) issues.Add(new("noPull", false, null, null, null, null));
        if (!movements.Contains("hinge")) issues.Add(new("noHinge", false, null, null, null, null));
        if (evidence.Count == 0) issues.Add(new("noHistory", false, null, null, null, null));
        return new(owner, Version, issues.Any(i => i.Blocking) ? null : plan, days.ToArray(), issues.ToArray(),
            patches, historyCount);
    }
}
