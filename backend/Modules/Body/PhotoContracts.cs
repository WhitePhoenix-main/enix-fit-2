using System.Text.Json.Serialization;

namespace EnixFit.Body;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PhotoUpload(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] DateOnly Date,
    [property: JsonRequired] int Width,
    [property: JsonRequired] int Height,
    [property: JsonRequired] byte[] Rgb)
{
    internal bool IsValid() => OperationId != Guid.Empty && BaseRevision >= 0 && BodyRules.ValidDate(Date) &&
        Width is >= 1 and <= 1280 && Height is >= 1 and <= 1280 && Rgb?.Length == Width * Height * 3;
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PhotoChange(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] DateOnly? Date)
{
    internal bool IsValid() => OperationId != Guid.Empty && BaseRevision >= 0 && Id != Guid.Empty &&
        (Action == "editDate" && Date is { } date && BodyRules.ValidDate(date) || Action == "delete" && Date == null);
}
