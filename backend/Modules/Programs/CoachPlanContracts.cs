using System.Data.Common;
using System.Text.Json.Serialization;

namespace EnixFit.Programs;

// Internal to the server's assignment workflow. Never serialize this mapping to a coach.
public sealed record CoachPlanScope(Guid AssignmentId, Guid ProgramId, int ManagedVersion);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachSlot(Guid AssignmentId, Guid SlotId, int Ordinal, int ProgramRevision, PlanDay Day);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachEdit(
    [property: JsonRequired] Guid SlotId,
    [property: JsonRequired] Guid GoalId,
    [property: JsonRequired] int ProgramRevision,
    [property: JsonRequired] decimal? Weight,
    [property: JsonRequired] int RepsMin,
    [property: JsonRequired] int RepsMax);

public interface ICoachPlans
{
    Task JoinAsync(DbTransaction tx, Guid owner, bool write, CancellationToken token);
    Task<CoachSlot[]> UpcomingAsync(Guid owner, CoachPlanScope[] plans, DateTimeOffset now, CancellationToken token);
    Task<PlanGoal> CheckAsync(Guid owner, CoachPlanScope scope, CoachEdit edit, DateTimeOffset now,
        CancellationToken token);
    Task<int> ApproveAsync(Guid owner, CoachPlanScope scope, CoachEdit edit, PlanGoal previous,
        DateTimeOffset now, CancellationToken token);
}
