using System.Text.Json.Serialization;
using EnixFit.Programs;

namespace EnixFit.Progression;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlannerRequest(
    [property: JsonRequired] string Goal,
    [property: JsonRequired] string Experience,
    [property: JsonRequired] int Frequency,
    [property: JsonRequired] int Minutes,
    [property: JsonRequired] string Mode,
    [property: JsonRequired] int CycleDays,
    [property: JsonRequired] int[] Weekdays,
    [property: JsonRequired] DateOnly StartOn,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] string TimeZone,
    [property: JsonRequired] string Locale,
    [property: JsonRequired] Guid? GymId,
    [property: JsonRequired] string[] Equipment,
    [property: JsonRequired] string[] Priorities,
    [property: JsonRequired] Guid[] PreferredIds,
    [property: JsonRequired] Guid[] ExcludedIds,
    [property: JsonRequired] string[] ExcludedMovements,
    [property: JsonRequired] Guid? ProgramId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string[] SelectedIds);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlannerPreview(Guid UserId, string RuleVersion, ProgramPlan? Draft, PlannerDay[] Days,
    PlannerIssue[] Issues, PlannerPatch[] Patches, int HistoryCount);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlannerDay(Guid BlockId, Guid DayId, int Seconds, PlannerPick[] Picks);

public sealed record PlannerPick(Guid ItemId, Guid ExerciseId, string[] Reasons, Guid[] SessionIds);

public sealed record PlannerIssue(string Code, bool Blocking, Guid? DayId, Guid? ItemId, Guid? ExerciseId,
    string? Muscle);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlannerPatch(string Id, string Reason, Guid BlockId, Guid DayId, PlanItem Before,
    PlanItem After, int SecondsDelta);
