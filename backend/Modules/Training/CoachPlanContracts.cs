using System.Data.Common;
using System.Text.Json.Serialization;
using EnixFit.Programs;

namespace EnixFit.Training;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachWorkout(Guid Id, Guid AssignmentId, int Revision, DateOnly Date, string Unit,
    int PlannedSets, int CompletedSets, int Reps);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachFacts(Guid AssignmentId, string Unit, CoachPerformedSet[] Sets);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record CoachPerformedSet(Guid ExerciseId, int Position, int SetNumber, string Kind, string Side,
    string Load, decimal? Weight, int? Reps);

public interface ICoachWorkouts
{
    Task<CoachWorkout[]> ReadAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, bool write,
        CancellationToken token);
    Task<CoachFacts?> ReadSetsAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, Guid workoutId,
        int revision, CancellationToken token);
}
