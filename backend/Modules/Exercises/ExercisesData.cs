using System.Data.Common;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Exercises;

public interface IExercisesData
{
    Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token);
}

internal sealed class ExercisesData(ExerciseStore db) : IExercisesData
{
    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    public async Task WriteAsync(DbTransaction tx, Guid owner, Stream output, CancellationToken token)
    {
        await JoinAsync(tx, token);
        var library = new
        {
            Exercises = db.CustomExercises.AsNoTracking().Where(e => e.OwnerId == owner)
                .OrderBy(e => e.Id).Select(e => Exercise.From(e)).AsAsyncEnumerable(),
            Notes = db.Notes.AsNoTracking().Where(n => n.OwnerId == owner).OrderBy(n => n.ExerciseId)
                .Select(n => new ExerciseNote(n.ExerciseId, n.Text)).AsAsyncEnumerable(),
            Gyms = db.Gyms.AsNoTracking().Where(g => g.OwnerId == owner).Include(g => g.Items)
                .OrderBy(g => g.Id).Select(g => Gym.From(g)).AsAsyncEnumerable()
        };
        await using var json = new ArchiveJson(output, token);
        json.Start();
        await json.RowsAsync("exercises", library.Exercises);
        await json.RowsAsync("notes", library.Notes);
        await json.RowsAsync("gyms", library.Gyms);
        await json.FinishAsync();
    }
}
