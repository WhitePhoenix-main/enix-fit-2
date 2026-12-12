using System.Data.Common;
using System.Text.Json.Serialization;

namespace EnixFit.Training;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ImportRequest(
    [property: JsonRequired] string Csv,
    [property: JsonRequired] string TimeZone,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] ImportMapping[] Mappings)
{
    public override string ToString() => nameof(ImportRequest);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ImportMapping(
    [property: JsonRequired] string Name,
    [property: JsonRequired] Guid ExerciseId);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ImportCommit(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] string PreviewId,
    [property: JsonRequired] ImportRequest Input)
{
    public override string ToString() => nameof(ImportCommit);
}

public sealed record ImportReport(Guid UserId, string Format, string PreviewId, string Unit, string TimeZone,
    string[] Movements, ImportWorkout[] Workouts, ImportIssue[] Issues)
{
    public override string ToString() => nameof(ImportReport);
}

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ImportWorkout(int Line, DateTimeOffset? StartedAt, string Title, string Status, ImportSet[] Sets);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ImportSet(int Line, string Exercise, decimal? Weight, int? Reps, int? DurationSeconds,
    decimal? DistanceMeters, bool Warmup);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ImportIssue(int Line, string Code);

public sealed record TrainingArchive(WorkoutSession[] Sessions, byte[] Csv, int ExportedSets, int OmittedSets);

public interface ITrainingArchive
{
    Task<TrainingArchive> ReadAsync(DbTransaction tx, Guid owner, int maxBytes, CancellationToken token);
}

internal sealed class ImportFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}

internal interface ITrainingImports
{
    Task<ImportReport> PreviewAsync(Guid owner, ImportRequest request, CancellationToken token);
    Task<ImportReport> CommitAsync(Guid owner, ImportCommit request, CancellationToken token);
}
