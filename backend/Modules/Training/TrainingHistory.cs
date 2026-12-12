using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Training;

public interface ITrainingHistory
{
    IAsyncEnumerable<WorkoutSession> CompletedAsync(Guid owner, DateOnly through, CancellationToken token);
}

internal sealed class TrainingHistory(TrainingStore db) : ITrainingHistory
{
    public async IAsyncEnumerable<WorkoutSession> CompletedAsync(Guid owner, DateOnly through,
        [EnumeratorCancellation] CancellationToken token)
    {
        // The last civil day in zones west of UTC extends into the following UTC day.
        // No lower bound: an older set may still be a personal record.
        var exclusive = new DateTimeOffset(through.AddDays(2).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var rows = db.Sessions.AsNoTracking().Where(row => row.OwnerId == owner &&
                row.Status == "completed" && row.StartedAt < exclusive)
            .OrderBy(row => row.StartedAt).ThenBy(row => row.Id).AsAsyncEnumerable();
        await foreach (var row in rows.WithCancellation(token))
        {
            var zone = TimeZoneInfo.FindSystemTimeZoneById(row.TimeZone);
            var local = TimeZoneInfo.ConvertTime(row.StartedAt, zone);
            if (DateOnly.FromDateTime(local.DateTime) <= through) yield return row.ToSession();
        }
    }
}
