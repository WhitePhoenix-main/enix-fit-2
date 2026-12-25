using System.Text.Json;
using System.Text.Json.Serialization;
using EnixFit.Programs;

namespace EnixFit.Training;

public sealed record TrainingLog(Guid UserId, WorkoutSession? Active, WorkoutSession[] History);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutSession(Guid Id, int Revision, string Status, DateTimeOffset StartedAt,
    DateTimeOffset? FinishedAt, DateTimeOffset? PausedAt, long PausedMs, string TimeZone, string Unit,
    Guid? RepeatedFrom, WorkoutData Data, ExerciseSnapshot[] Snapshots,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PlanSnapshot? Plan = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ImportSource = null);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ExerciseSnapshot(Guid EntryId, Guid ExerciseId, int Version, string Ru, string En,
    string Load, string[] Primary, string[] Secondary, string[] Equipment);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutCommand(
    [property: JsonRequired] Guid SessionId,
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] string TimeZone,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] Guid? RepeatedFrom,
    [property: JsonRequired] WorkoutData Data,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    [property: JsonConverter(typeof(UtcOccurrenceConverter))] DateTimeOffset? OccurredAt = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PlanReference? Plan = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid[]? AdjustmentIds = null);

// Require an explicit UTC offset even if the API host runs in UTC. A missing
// occurrence also stays absent when hashing a command accepted before Stage 06.
internal sealed class UtcOccurrenceConverter : JsonConverter<DateTimeOffset?>
{
    public override DateTimeOffset? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        if (reader.TokenType != JsonTokenType.String || !reader.TryGetDateTimeOffset(out var value) ||
            value.Offset != TimeSpan.Zero)
            throw new JsonException();
        var text = reader.GetString()!;
        if (!text.EndsWith('Z') && !text.EndsWith("+00:00", StringComparison.Ordinal))
            throw new JsonException();
        return value;
    }

    public override void Write(Utf8JsonWriter writer, DateTimeOffset? value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value!.Value);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutData(
    [property: JsonRequired] string Title,
    [property: JsonRequired] string Notes,
    [property: JsonRequired] WorkoutEntry[] Entries,
    [property: JsonRequired] DateTimeOffset? RestUntil,
    [property: JsonRequired] int RestLeftMs,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Recovery = null);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutEntry(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] Guid ExerciseId,
    [property: JsonRequired] int Group,
    [property: JsonRequired] string Notes,
    [property: JsonRequired] WorkoutSet[] Sets);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutSet(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] bool Done,
    [property: JsonRequired] decimal? Weight,
    [property: JsonRequired] int? Reps,
    [property: JsonRequired] int? DurationSeconds,
    [property: JsonRequired] decimal? DistanceMeters,
    [property: JsonRequired] decimal? Rir,
    [property: JsonRequired] decimal? Rpe,
    [property: JsonRequired] string Kind,
    [property: JsonRequired] string Role,
    [property: JsonRequired] string Side,
    [property: JsonRequired] bool Amrap,
    [property: JsonRequired] string Structure,
    [property: JsonRequired] string Notes,
    [property: JsonRequired] WorkoutSegment[] Segments,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? Skipped = null);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record WorkoutSegment(
    [property: JsonRequired] decimal? Weight,
    [property: JsonRequired] int Reps,
    [property: JsonRequired] int PauseSeconds);
