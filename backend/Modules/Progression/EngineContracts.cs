using System.Text.Json.Serialization;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Progression;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineBook(Guid UserId, int Revision, string Mode, EngineCard[] Cards);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] string? Mode,
    [property: JsonRequired] PlanReference? Reference,
    [property: JsonRequired] Guid? ItemId,
    [property: JsonRequired] Guid? GymId,
    [property: JsonRequired] RuleOptions? Options,
    [property: JsonRequired] Guid? CardId,
    [property: JsonRequired] decimal? Weight)
{
    // Omit the absent field from fingerprints of commands issued before R00.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? SourceRevision { get; init; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record RuleOptions(
    [property: JsonRequired] string Strategy,
    [property: JsonRequired] decimal MaxStep,
    [property: JsonRequired] decimal? Percent,
    [property: JsonRequired] int? Total,
    [property: JsonRequired] decimal? Threshold,
    [property: JsonRequired] string? Metric);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineCard(Guid Id, PlanReference Reference, Guid ItemId, Guid ExerciseId,
    string NameRu, string NameEn, string Unit, Guid? GymId, RuleOptions Options, DateTimeOffset CreatedAt,
    EngineResult Result, string Decision, decimal? AcceptedWeight, Guid? SessionId)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool Restricted { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ExpiredReason { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public EngineBaseline? Baseline { get; init; }
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineBaseline(string Status, int SessionRevision, int ProgramVersion);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineResult(string RuleVersion, string Status, string Reason,
    decimal? OriginalWeight, decimal? ProposedWeight, int[] OriginalReps, int[] ProposedReps,
    decimal[] AvailableWeights, EngineSource[] Sources, PlanGoal[] Goals, int ExerciseVersion, string[] Equipment)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? ComparableCount { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Load { get; init; }
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EngineSource(Guid SessionId, int Revision, DateTimeOffset FinishedAt, Guid EntryId,
    Guid[] SetIds, bool[] Done, decimal?[] Weights, int?[] Reps, decimal?[] Rir, decimal?[] Rpe, string Unit)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool Counted { get; init; }
}

public sealed record EngineInput(string Mode, PlanSnapshot Plan, Guid ItemId, string Unit,
    RuleOptions Options, Gym? Gym, WorkoutSession[] History, Exercise Exercise)
{
    internal BaselineChange[] Changes { get; init; } = [];
}

internal sealed record BaselineChange(Guid ProgramId, int Version, Guid ItemId, Guid CardId, Guid SessionId,
    int SessionRevision, decimal Weight);
