using System.Text.Json.Serialization;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Coaching;

public sealed record CoachBook(Guid UserId, int Revision, CoachInvite? Invite, CoachLink[] Links, CoachNotice[] Notices);

public sealed record CoachInvite(Guid Id, string Alias, DateTimeOffset ExpiresAt);

public sealed record CoachLink(Guid Id, bool AsCoach, string Alias, string MyAlias, string Status, bool Results,
    bool Feedback);

public sealed record CoachNotice(Guid Id, Guid LinkId, string Kind, DateTimeOffset At, bool Seen);

public sealed record CoachRoom(Guid UserId, int Revision, CoachLink Link, CoachAssignment[] Assignments,
    CoachWorkout[] Workouts, CoachMessage[] Messages, CoachSlot[] Upcoming, CoachProposal[] Proposals);

public sealed record CoachAssignment(Guid Id, string Name, int Version, Guid? CopyId, bool Taken, ProgramPlan Plan,
    PlanExerciseName[] Exercises);

public sealed record CoachMessage(Guid Id, Guid WorkoutId, bool ByCoach, string Text, DateTimeOffset At);

public sealed record CoachProposal(Guid Id, Guid AssignmentId, CoachEdit Edit, PlanGoal Previous, bool Stale);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] Guid? Id,
    [property: JsonRequired] string? Code,
    [property: JsonRequired] string? Alias,
    [property: JsonRequired] bool? Results,
    [property: JsonRequired] bool? Feedback,
    [property: JsonRequired] Guid? ProgramId,
    [property: JsonRequired] int? Version,
    [property: JsonRequired] Guid? WorkoutId,
    [property: JsonRequired] string? Text,
    [property: JsonRequired] CoachEdit? Edit)
{
    public override string ToString() => nameof(CoachCommand);
}

internal sealed class CoachingFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
