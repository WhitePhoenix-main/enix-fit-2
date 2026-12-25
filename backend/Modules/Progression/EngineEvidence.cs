using System.Data.Common;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Progression;

internal sealed class EngineEvidence(ITrainingEvidence training, IPlanPreview programs, IGymEvidence gyms,
    IExerciseLookup exercises, TimeProvider clock, ProgressionStore db)
{
    public async Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token)
    {
        // All writers use the same lock order, including the Training start path.
        await training.JoinAsync(transaction, owner, write, token);
        await programs.JoinAsync(transaction, owner, write, token);
        await gyms.JoinAsync(transaction, token);
    }

    public async Task<EvaluationContext> ReadAsync(Guid owner, Guid[] programIds, Guid?[] gymIds, bool write,
        CancellationToken token, Guid[]? appliedExercises = null)
    {
        var plans = await programs.ReadAsync(owner, programIds.Distinct().ToArray(), clock.GetUtcNow(), token,
            includePersonal: appliedExercises is { Length: > 0 });
        return await LoadAsync(owner, plans, gymIds, write, token, appliedExercises);
    }

    public async Task<EvaluationContext> AtStartAsync(DbTransaction transaction, Guid owner, PlanSnapshot plan,
        string unit, Guid?[] gymIds, CancellationToken token)
    {
        // Training already locked the owner and reserved the slot in Programs.
        // Use the verified snapshot; this slot is no longer pending.
        await gyms.JoinAsync(transaction, token);
        var plans = new Dictionary<Guid, PendingPlan> { [plan.Reference.ProgramId] = new(unit, plan) };
        return await LoadAsync(owner, plans, gymIds, true, token);
    }

    private async Task<EvaluationContext> LoadAsync(Guid owner, IReadOnlyDictionary<Guid, PendingPlan> plans,
        Guid?[] gymIds, bool write, CancellationToken token, Guid[]? appliedExercises = null)
    {
        var ids = gymIds.OfType<Guid>().Distinct().ToArray();
        var available = await gyms.ReadAsync(owner, ids, write, token);
        var exerciseIds = plans.Values.SelectMany(plan => plan.Snapshot?.Day.Items ?? [])
            .Select(item => item.ExerciseId).Concat(appliedExercises ?? []).Distinct().ToArray();
        var catalog = await exercises.ForOwnerAsync(owner, exerciseIds, token);
        var history = await training.RecentAsync(owner, token);
        var programsInHistory = history.Select(s => s.Plan?.Reference).OfType<PlanReference>()
            .Where(r => plans.ContainsKey(r.ProgramId)).ToArray();
        BaselineChange[] changes = [];
        if (programsInHistory.Length > 0)
        {
            var earliest = programsInHistory.Min(r => r.Version);
            var programIds = programsInHistory.Select(r => r.ProgramId).Distinct().ToArray();
            changes = await db.Cards.AsNoTracking().Where(c => c.OwnerId == owner &&
                    programIds.Contains(c.ProgramId) && c.SavedVersion > earliest)
                .Select(c => new BaselineChange(c.ProgramId, c.SavedVersion!.Value, c.ItemId, c.Id,
                    c.SessionId!.Value, c.SavedSourceRevision!.Value, c.AcceptedWeight!.Value))
                .ToArrayAsync(token);
        }
        return new(plans, available, catalog, history, changes);
    }
}

internal sealed record EvaluationContext(IReadOnlyDictionary<Guid, PendingPlan> Plans,
    IReadOnlyDictionary<Guid, GymSnapshot> Gyms, IReadOnlyDictionary<Guid, Exercise> Exercises,
    WorkoutSession[] History, BaselineChange[] Changes)
{
    public EngineInput Input(string mode, PlanReference reference, Guid itemId, Guid? gymId, RuleOptions options)
    {
        if (!Plans.TryGetValue(reference.ProgramId, out var plan)) throw new EngineFault(404, "not_found");
        if (plan.Snapshot == null || plan.Snapshot.Reference != reference) throw new EngineFault(409, "plan_changed");
        var item = plan.Snapshot.Day.Items.SingleOrDefault(item => item.Id == itemId);
        if (item == null || !Exercises.TryGetValue(item.ExerciseId, out var exercise) ||
            gymId.HasValue && !Gyms.ContainsKey(gymId.Value))
            throw new EngineFault(404, "not_found");
        return new(mode, plan.Snapshot, itemId, plan.Unit, options, gymId == null ? null : Gyms[gymId.Value].Gym,
            History, exercise) { Changes = Changes };
    }

    public bool Current(string mode, EngineCard card, int? gymRevision) =>
        Expiry(mode, card, gymRevision) == null;

    public string? Expiry(string mode, EngineCard card, int? gymRevision)
    {
        if (card.Result.RuleVersion != EnixEngine.RuleVersion) return "rule";
        if (card.Result.Sources.Any(source =>
            !History.Any(s => s.Id == source.SessionId && s.Revision == source.Revision)))
            return "sourceChanged";
        if (card.GymId is Guid id && (!Gyms.TryGetValue(id, out var gym) || gym.Revision != gymRevision))
            return "gym";
        try
        {
            var input = Input(mode, card.Reference, card.ItemId, card.GymId, card.Options);
            return input.Unit == card.Unit && input.Exercise.Id == card.ExerciseId &&
                EngineHash.Same(card.Result, EnixEngine.Evaluate(input)) ? null : "changed";
        }
        catch (EngineFault)
        {
            return "plan";
        }
    }

    public EngineBaseline? Available(EngineCard card, int? gymRevision)
    {
        if (!Plans.TryGetValue(card.Reference.ProgramId, out var pending) ||
            pending.Personal is not { } current || pending.Unit != card.Unit ||
            card.GymId is not Guid gymId || !Gyms.TryGetValue(gymId, out var gym) || gym.Revision != gymRevision ||
            !Exercises.TryGetValue(card.ExerciseId, out var exercise) ||
            exercise.Version != card.Result.ExerciseVersion || exercise.Load != card.Result.Load ||
            !exercise.Equipment.Order(StringComparer.Ordinal).SequenceEqual(card.Result.Equipment.Order(StringComparer.Ordinal)))
            return null;
        var session = History.SingleOrDefault(s => s.Id == card.SessionId);
        if (session?.Plan is not { } plan || plan.Reference != card.Reference || plan.Deload ||
            plan.WeightDeltaPct != 0 || card.Result.Sources.Any(source =>
                !History.Any(s => s.Id == source.SessionId && s.Revision == source.Revision))) return null;
        var applied = plan.Adjustments?.SingleOrDefault(a => a.ItemId == card.ItemId);
        if (applied?.CardId != card.Id || applied.RuleVersion != card.Result.RuleVersion ||
            applied.Weight != card.AcceptedWeight || !applied.Reps.SequenceEqual(card.Result.ProposedReps))
            return null;
        var day = current.Plan.Blocks.SelectMany(b => b.Days).SingleOrDefault(d => d.Id == plan.Day.Id);
        var item = day?.Items.SingleOrDefault(i => i.Id == card.ItemId);
        if (item == null || item.ExerciseId != card.ExerciseId ||
            !item.Sets.Where(g => g.Kind == "work").SequenceEqual(card.Result.Goals) ||
            current.Plan.Mode == "fixed" && !current.Slots.Any(s => s.DayId == plan.Day.Id && s.Status == "pending"))
            return null;
        var input = new EngineInput("adaptive", plan, item.Id, pending.Unit, card.Options, gym.Gym,
            History, exercise) { Changes = Changes };
        return EnixEngine.SupportsBase(input, card, current.Version, session)
            ? new("available", session.Revision, current.Version) : null;
    }
}

internal static class EngineHash
{
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        Converters = { new CanonicalNumber() }
    };

    public static byte[] Compute<T>(T value) => SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value, Options));
    public static bool Same(EngineResult a, EngineResult b) =>
        CryptographicOperations.FixedTimeEquals(Compute(a), Compute(b));

    private sealed class CanonicalNumber : JsonConverter<decimal>
    {
        public override decimal Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
            reader.GetDecimal();

        public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options) =>
            writer.WriteRawValue(value.ToString("G29", CultureInfo.InvariantCulture));
    }
}
