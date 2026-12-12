using System.Data.Common;
using System.Text.Json.Serialization;
using EnixFit.Programs;

namespace EnixFit.Training;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachWorkout(Guid Id, Guid AssignmentId, int Revision, DateOnly Date, string Unit,
    int PlannedSets, int CompletedSets, int Reps);

public interface ICoachWorkouts
{
    Task<CoachWorkout[]> ReadAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, bool write,
        CancellationToken token);
}
