using System.Text.Json.Serialization;

namespace EnixFit.Analytics;

public sealed record AnalyticsReport(Guid UserId, string RuleVersion, ProgressPeriod Current,
    ProgressPeriod? Previous, StrengthSeries[] Series);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProgressPeriod(DateOnly From, DateOnly To, int Sessions, int Days, long DurationMs,
    int WorkSets, int WarmupSets, decimal? Recovery, int RecoveryCount, ActivityDay[] Activity,
    ActivitySession[] Workouts, VolumeRow[] Volumes, MuscleRow[] Muscles, EffortBin[] Effort);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ActivityDay(DateOnly Date, int Sessions, long DurationMs, int WorkSets, int WarmupSets);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ActivitySession(Guid SessionId, int Revision, DateOnly Date, string Title, long DurationMs,
    int WorkSets, int WarmupSets, int? Recovery, bool Deload)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool DurationUnknown { get; init; }
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record VolumeRow(string Load, string Unit, decimal? Work, decimal? Warmup, int WorkSets, int WarmupSets,
    long Reps, long DurationSeconds, decimal DistanceMeters, Guid[] SessionIds);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record MuscleRow(string Muscle, int Direct, int Indirect, int Sessions, Guid[] SessionIds);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record EffortBin(string Scale, decimal Value, int Count, Guid[] SessionIds);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record StrengthSeries(Guid ExerciseId, int Version, string Ru, string En, string Load, string Unit,
    string Side, string[] Equipment, StrengthPoint[] Points, StrengthPoint[] Previous, BestSet[] Records,
    string Observation)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? RecoveryObservation { get; init; }
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record StrengthPoint(Guid SessionId, int Revision, DateOnly Date, decimal? Weight, int Reps,
    decimal? Estimate, int? Recovery, bool Deload, Guid EntryId, Guid SetId);

public sealed record BestSet(string Metric, StrengthPoint Source);
