using System.Data.Common;
using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Training;

internal sealed class TrainingArchiveReader(TrainingStore db) : ITrainingArchive
{
    public async Task<TrainingArchive> ReadAsync(DbTransaction tx, Guid owner, int maxBytes, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
        var size = await db.Database.SqlQuery<long>($"""
            SELECT COALESCE(sum(octet_length("Content"::text)), 0) AS "Value"
            FROM training."Sessions" WHERE "OwnerId" = {owner}
            """).SingleAsync(token);
        if (size >= maxBytes) throw new InvalidDataException();
        var rows = db.Sessions.AsNoTracking().Where(s => s.OwnerId == owner)
            .OrderBy(s => s.StartedAt).ThenBy(s => s.Id).AsAsyncEnumerable();
        var sessions = new List<WorkoutSession>();
        await foreach (var row in rows.WithCancellation(token))
            sessions.Add(row.ToSession());
        return Format(sessions.ToArray(), maxBytes - (int)size);
    }

    private static string Quote(string value) => "\"" + value.Replace("\"", "\"\"") + "\"";

    // Keep every free-text cell explicitly marked, including apparently safe values.
    // A literal "txt:" at the start of the source survives a round trip.
    private static string Text(string value) => Quote(TrainingCsv.Prefix + value);
    private static string Instant(DateTimeOffset value) =>
        Quote(value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture));

    internal static TrainingArchive Format(WorkoutSession[] sessions, int maxBytes)
    {
        using var buffer = new MemoryStream();
        void Write(string line)
        {
            var bytes = Encoding.UTF8.GetBytes(line + "\r\n");
            if (bytes.Length > maxBytes - buffer.Length) throw new InvalidDataException();
            buffer.Write(bytes);
        }
        Write(TrainingCsv.Header);
        int exported = 0, omitted = 0;
        foreach (var session in sessions)
        {
            var source = session.ImportSource ?? "enix";
            var day = source == "fitnotes"
                ? TimeZoneInfo.ConvertTime(session.StartedAt, TimeZoneInfo.FindSystemTimeZoneById(session.TimeZone))
                    .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
                : "";
            var snapshots = session.Snapshots.ToDictionary(s => s.EntryId);
            foreach (var (position, entry) in session.Data.Entries.Index())
            {
                foreach (var (index, set) in entry.Sets.Index())
                {
                    if (session.Status != "completed" || !set.Done || set.Structure != "regular")
                    {
                        omitted++;
                        continue;
                    }
                    if (session.FinishedAt == null || !snapshots.TryGetValue(entry.Id, out var movement) ||
                        movement.ExerciseId != entry.ExerciseId)
                        throw new InvalidDataException();
                    Write(string.Create(CultureInfo.InvariantCulture,
                        $"{Quote(TrainingCsv.Version)},{Quote(session.Id.ToString("D"))},{Instant(session.StartedAt)}," +
                        $"{Instant(session.FinishedAt.Value)},{Text(session.Data.Title)},{Quote(session.Unit)}," +
                        $"{position + 1},{Text(movement.En)},{Quote(movement.Load)},{index + 1},{Quote(set.Kind)}," +
                        $"{set.Weight:0.###},{set.Reps},{set.DurationSeconds},{set.DistanceMeters:0.###}," +
                        $"{Text(set.Notes)},{Quote(source)},{Quote(day)}"));
                    exported++;
                }
            }
        }
        return new(sessions, buffer.ToArray(), exported, omitted);
    }
}
