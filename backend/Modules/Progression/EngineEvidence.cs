using System.Data.Common;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Progression;

internal sealed class EngineEvidence(ITrainingEvidence training, IPlanPreview programs, IGymEvidence gyms,
    IExerciseLookup exercises, TimeProvider clock)
{
    public async Task JoinAsync(DbTransaction transaction, Guid owner, bool write, CancellationToken token)
    {
        // All writers use the same lock order, including the Training start path.
        await training.JoinAsync(transaction, owner, write, token);
        await programs.JoinAsync(transaction, owner, write, token);
        await gyms.JoinAsync(transaction, token);
    }

    public async Task<EvaluationContext> ReadAsync(Guid owner, Guid[] programIds, Guid?[] gymIds, bool write,
        CancellationToken token)
    {
        var plans = await programs.ReadAsync(owner, programIds.Distinct().ToArray(), clock.GetUtcNow(), token);
        return await LoadAsync(owner, plans, gymIds, write, token);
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
        Guid?[] gymIds, bool write, CancellationToken token)
    {
        var ids = gymIds.OfType<Guid>().Distinct().ToArray();
        var available = await gyms.ReadAsync(owner, ids, write, token);
        var exerciseIds = plans.Values.SelectMany(plan => plan.Snapshot?.Day.Items ?? [])
            .Select(item => item.ExerciseId).Distinct().ToArray();
        var catalog = await exercises.ForOwnerAsync(owner, exerciseIds, token);
        var history = await training.RecentAsync(owner, token);
        return new(plans, available, catalog, history);
    }
}

internal sealed record EvaluationContext(IReadOnlyDictionary<Guid, PendingPlan> Plans,
    IReadOnlyDictionary<Guid, GymSnapshot> Gyms, IReadOnlyDictionary<Guid, Exercise> Exercises,
    WorkoutSession[] History)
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
            History, exercise);
    }

    public bool Current(string mode, EngineCard card, int? gymRevision)
    {
        if (card.GymId is Guid id && (!Gyms.TryGetValue(id, out var gym) || gym.Revision != gymRevision))
            return false;
        try
        {
            var input = Input(mode, card.Reference, card.ItemId, card.GymId, card.Options);
            return input.Unit == card.Unit && input.Exercise.Id == card.ExerciseId &&
                EngineHash.Same(card.Result, EnixEngine.Evaluate(input));
        }
        catch (EngineFault)
        {
            return false;
        }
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
