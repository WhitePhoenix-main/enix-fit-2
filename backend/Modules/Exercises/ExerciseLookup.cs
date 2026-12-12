using Microsoft.EntityFrameworkCore;

namespace EnixFit.Exercises;

public static class MuscleKeys
{
    public static bool Contains(string key) => ExerciseRules.IsMuscle(key);
}

public static class EquipmentKeys
{
    public static bool Contains(string key) => ExerciseRules.IsEquipment(key);
}

public static class MovementKeys
{
    public static bool Contains(string key) => ExerciseRules.IsMovement(key);
}

public interface IPlanningCatalog
{
    Task<Exercise[]> ForOwnerAsync(Guid ownerId, CancellationToken token);
}

internal sealed class PlanningCatalog(ExerciseStore db, EditorialCatalog catalog) : IPlanningCatalog
{
    public async Task<Exercise[]> ForOwnerAsync(Guid ownerId, CancellationToken token)
    {
        // The planner needs classification, never the owner's text or instructions.
        var rows = await db.CustomExercises.AsNoTracking().Where(row => row.OwnerId == ownerId)
            .OrderBy(row => row.Id).Select(row => new { row.Id, row.Muscle, row.Equipment, row.Movement, row.Load })
            .ToArrayAsync(token);
        var blank = new ExerciseText("", [], []);
        return [.. catalog.Exercises, .. rows.Select(row => new Exercise(row.Id, 1, blank, blank, [row.Muscle],
            [], [row.Equipment], row.Movement, row.Load, [], "", "", true))];
    }
}

public interface IExerciseLookup
{
    Task<IReadOnlyDictionary<Guid, Exercise>> ForOwnerAsync(Guid ownerId,
        IReadOnlyCollection<Guid> exerciseIds, CancellationToken token);
}

internal sealed class ExerciseLookup(ExerciseStore db, EditorialCatalog catalog) : IExerciseLookup
{
    public async Task<IReadOnlyDictionary<Guid, Exercise>> ForOwnerAsync(Guid ownerId,
        IReadOnlyCollection<Guid> exerciseIds, CancellationToken token)
    {
        var matches = catalog.Exercises.Where(exercise => exerciseIds.Contains(exercise.Id))
            .ToDictionary(exercise => exercise.Id);
        var missing = exerciseIds.Except(matches.Keys).ToArray();
        if (missing.Length != 0)
        {
            var personal = await db.CustomExercises.AsNoTracking()
                .Where(row => row.OwnerId == ownerId && missing.Contains(row.Id)).ToListAsync(token);
            foreach (var row in personal) matches.Add(row.Id, Exercise.From(row));
        }
        return matches;
    }
}
