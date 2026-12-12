using System.Text.Json.Serialization;

namespace EnixFit.Body;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record BodyBook(Guid UserId, int Revision, BodyMetric[] Metrics, BodyEntry[] Entries,
    BodyGoal[] Goals, BodyPhoto[] Photos, bool PhotosEnabled);

public sealed record BodyMetric(string Key, string Name);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record BodyEntry(Guid Id, string Metric, DateOnly Date, decimal Value, string Unit);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record BodyGoal(string Metric, decimal Value, string Unit);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record BodyPhoto(Guid Id, DateOnly Date, int Width, int Height);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record BodyCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] Guid? Id,
    [property: JsonRequired] string? Name,
    [property: JsonRequired] string? Metric,
    [property: JsonRequired] DateOnly? Date,
    [property: JsonRequired] decimal? Value,
    [property: JsonRequired] string? Unit);

internal interface IPhotoAvailability
{
    bool Enabled { get; }
}

internal sealed class BodyFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
