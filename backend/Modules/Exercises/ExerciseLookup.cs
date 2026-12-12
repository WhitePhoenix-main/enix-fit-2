using Microsoft.EntityFrameworkCore;

namespace EnixFit.Exercises;

public static class MuscleKeys
{
    public static bool Contains(string key) => ExerciseRules.IsMuscle(key);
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
