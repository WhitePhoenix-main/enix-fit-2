using System.Text.Json.Serialization;

namespace EnixFit.Programs;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProgramBook(Guid UserId, ProgramView[] Programs, Guid? PrimaryProgramId, int PrimaryRevision);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PrimaryProgramCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] Guid? ProgramId);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProgramView(Guid Id, int Revision, int Version, ProgramPlan Plan, PlanSlot? Next,
    PlanSlot[] Slots);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ProgramPlan(
    [property: JsonRequired] string Name,
    [property: JsonRequired] string Mode,
    [property: JsonRequired] DateOnly StartOn,
    [property: JsonRequired] string TimeZone,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] PlanBlock[] Blocks);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PlanBlock(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] string Name,
    [property: JsonRequired] string[] Priorities,
    [property: JsonRequired] PlanWeek[] Weeks,
    [property: JsonRequired] PlanDay[] Days);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanWeek(
    [property: JsonRequired] int WeightDeltaPct,
    [property: JsonRequired] bool Deload);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanDay(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] string Name,
    [property: JsonRequired] int? Weekday,
    [property: JsonRequired] PlanItem[] Items);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanItem(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] Guid ExerciseId,
    [property: JsonRequired] Guid? AlternativeId,
    [property: JsonRequired] string Strategy,
    [property: JsonRequired] int Group,
    [property: JsonRequired] int RestSeconds,
    [property: JsonRequired] PlanGoal[] Sets);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanGoal(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] string Kind,
    [property: JsonRequired] decimal? Weight,
    [property: JsonRequired] int RepsMin,
    [property: JsonRequired] int RepsMax,
    [property: JsonRequired] decimal? Rir,
    [property: JsonRequired] decimal? Rpe);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanSlot(Guid Id, int Ordinal, Guid BlockId, Guid DayId, int Week, DateOnly? OriginalDate,
    DateOnly? Date, string Status, Guid? SessionId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PlanDay? CoachDay = null)
{
    internal bool ResetCoachOnDiscard { get; set; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProgramCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] string Action,
    [property: JsonRequired] Guid? ProgramId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] ProgramPlan? Plan,
    [property: JsonRequired] Guid? SlotId,
    [property: JsonRequired] DateOnly? Date);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanReference(
    [property: JsonRequired] Guid ProgramId,
    [property: JsonRequired] int Version,
    [property: JsonRequired] Guid SlotId);

public sealed record PlanExerciseName(Guid ExerciseId, string Ru, string En);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record AppliedTarget(Guid CardId, Guid ItemId, string RuleVersion, decimal Weight, int[] Reps);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record PlanSnapshot(PlanReference Reference, string ProgramName, string BlockName, int Week,
    PlanDay Day, bool Deload, int WeightDeltaPct, PlanExerciseName[]? Exercises = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] AppliedTarget[]? Adjustments = null);
