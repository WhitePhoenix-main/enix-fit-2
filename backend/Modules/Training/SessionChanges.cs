using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;

namespace EnixFit.Training;

internal static class SessionChanges
{
    public static async Task<ExerciseSnapshot[]?> ResolveAsync(Guid owner, WorkoutData data,
        SessionContent? previous, IExerciseLookup lookup, CancellationToken token)
    {
        var originals = previous?.Snapshots.ToDictionary(s => (s.EntryId, s.ExerciseId)) ?? [];
        var needed = data.Entries.Where(entry => !originals.ContainsKey((entry.Id, entry.ExerciseId)))
            .Select(entry => entry.ExerciseId).Distinct().ToArray();
        var available = await lookup.ForOwnerAsync(owner, needed, token);
        var snapshots = new List<ExerciseSnapshot>();
        foreach (var entry in data.Entries)
        {
            if (!originals.TryGetValue((entry.Id, entry.ExerciseId), out var snapshot))
            {
                if (!available.TryGetValue(entry.ExerciseId, out var exercise)) return null;
                snapshot = new(entry.Id, exercise.Id, exercise.Version, exercise.Ru.Name, exercise.En.Name,
                    exercise.Load, exercise.Primary, exercise.Secondary, exercise.Equipment);
            }
            snapshots.Add(snapshot);
        }
        return snapshots.ToArray();
    }

    public static void Apply(SessionRow row, WorkoutCommand command, ExerciseSnapshot[] snapshots,
        SessionContent? previous, DateTimeOffset now, PlanSnapshot? startedPlan = null)
    {
        if (row.PausedAt is { } pausedAt)
        {
            row.PausedMs += Math.Max(0, now.ToUnixTimeMilliseconds() - pausedAt.ToUnixTimeMilliseconds());
            row.PausedAt = null;
        }

        switch (command.Action)
        {
            case "pause":
                row.Status = "paused";
                row.PausedAt = now;
                break;
            case "resume":
                row.Status = "active";
                break;
            case "finish":
                row.Status = "completed";
                row.FinishedAt = now;
                row.RequiresRecalculation = true;
                break;
            case "revise":
                row.RequiresRecalculation = true;
                break;
            case "discard":
                row.Status = "discarded";
                row.FinishedAt = now;
                break;
        }

        // Keep only the cancellation marker so replay cannot recover discarded user content.
        var data = row.Status == "discarded"
            ? new WorkoutData("", "", [], null, 0)
            : WithTimer(command.Data, row.Status, now);
        if (row.Status == "discarded") snapshots = [];
        var marks = new Dictionary<Guid, DateTimeOffset>();
        foreach (var entry in data.Entries)
        {
            var original = previous?.Data.Entries.FirstOrDefault(saved =>
                saved.Id == entry.Id && saved.ExerciseId == entry.ExerciseId);
            foreach (var set in entry.Sets.Where(set => set.Done))
                marks[set.Id] = original?.Sets.Any(saved => saved.Id == set.Id && saved.Done) == true
                    ? previous!.CompletedSets.GetValueOrDefault(set.Id, now)
                    : now;
        }
        var plan = row.Status == "discarded" ? null : previous?.Plan ?? startedPlan;
        row.Content = JsonSerializer.Serialize(new SessionContent(data, snapshots, marks, plan, previous?.ImportSource),
            JsonSerializerOptions.Web);
        row.Revision++;
    }

    private static WorkoutData WithTimer(WorkoutData data, string status, DateTimeOffset now)
    {
        if (status == "completed")
            return data with { RestUntil = null, RestLeftMs = 0 };

        var left = data.RestUntil is { } end
            ? (int)Math.Clamp(end.ToUnixTimeMilliseconds() - now.ToUnixTimeMilliseconds(), 0, 86_400_000)
            : data.RestLeftMs;
        return status == "paused"
            ? data with { RestUntil = null, RestLeftMs = left }
            : data with { RestUntil = left > 0 ? now.AddMilliseconds(left) : null, RestLeftMs = 0 };
    }
}
