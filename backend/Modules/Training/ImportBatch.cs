using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;

namespace EnixFit.Training;

internal sealed class ImportGroup(string[] sourceKeys, ImportRow[] rows)
{
    internal string[] SourceKeys => sourceKeys;
    internal ImportRow First => rows[0];
    internal ImportRow[] Rows => rows;
    internal bool Invalid => rows.Any(r => r.Errors.Count != 0);

    internal void Validate(string format)
    {
        int entry = 0;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        string? last = null;
        foreach (var row in rows)
        {
            if (row.Start != First.Start || row.End != First.End || row.Title != First.Title || row.Group != First.Group)
                row.Errors.Add("inconsistent");
            if (format != "enix")
            {
                if (row.Name != last)
                {
                    if (format == "fitnotes" && !seen.Add(row.Name)) row.Errors.Add("inconsistent");
                    last = row.Name;
                    entry++;
                }
                row.Entry = entry;
            }
        }
        foreach (var group in rows.GroupBy(r => r.Entry))
        {
            var indices = new HashSet<int>();
            var name = group.First().Name;
            foreach (var row in group)
            {
                if (name != row.Name || !indices.Add(row.Index)) row.Errors.Add("inconsistent");
                if (indices.Count > 50 || row.Entry > 50) row.Errors.Add("limit");
            }
        }
        foreach (var excess in rows.Skip(300)) excess.Errors.Add("limit");
    }

    internal SessionRow Materialize(Guid owner, ImportRequest input)
    {
        var entries = new List<WorkoutEntry>();
        var snapshots = new List<ExerciseSnapshot>();
        var marks = new Dictionary<Guid, DateTimeOffset>();
        foreach (var position in rows.GroupBy(r => r.Entry).OrderBy(g => g.Key))
        {
            var movement = position.First().Movement!;
            var id = Guid.NewGuid();
            var sets = position.OrderBy(r => r.Index).Select(r => r.Completed(Guid.NewGuid())).ToArray();
            entries.Add(new(id, movement.Id, 0, "", sets));
            snapshots.Add(new(id, movement.Id, movement.Version, movement.Ru.Name, movement.En.Name,
                movement.Load, movement.Primary, movement.Secondary, movement.Equipment));
            foreach (var set in sets) marks[set.Id] = First.End!.Value;
        }
        var data = new WorkoutData(First.Title, "", entries.ToArray(), null, 0);
        var content = new SessionContent(data, snapshots.ToArray(), marks, ImportSource: First.Source);
        return new SessionRow
        {
            OwnerId = owner,
            Id = Guid.NewGuid(),
            Revision = 1,
            Status = "completed",
            StartedAt = First.Start!.Value,
            FinishedAt = First.End!.Value,
            TimeZone = input.TimeZone,
            Unit = input.Unit,
            Content = JsonSerializer.Serialize(content, JsonSerializerOptions.Web),
            RequiresRecalculation = true
        };
    }
}

internal sealed record ImportBatch(string Format, string[] Movements, ImportGroup[] Groups)
{
    internal static ImportBatch Parse(ImportRequest input, TimeZoneInfo zone,
        IReadOnlyDictionary<Guid, Exercise> available, DateTimeOffset now)
    {
        var (format, width, records) = TrainingCsv.Read(input.Csv);
        var mappings = input.Mappings.ToDictionary(x => x.Name, x => x.ExerciseId, StringComparer.Ordinal);
        var rows = new List<ImportRow>();
        var names = new HashSet<string>(StringComparer.Ordinal);
        var movements = new List<string>();
        DateTimeOffset? previous = null;
        foreach (var record in records)
        {
            var row = ImportRow.Parse(record, format, width, zone, now);
            if (ImportRow.ValidName(row.Name) && names.Add(row.Name))
            {
                if (names.Count > TrainingCsv.MaxMovements) throw TrainingCsv.TooLarge();
                movements.Add(row.Name);
            }
            if (format == "fitnotes" && row.Start.HasValue)
            {
                if (previous > row.Start) row.Errors.Add("inconsistent");
                previous = row.Start;
            }
            row.Resolve(input.Unit, mappings, available);
            rows.Add(row);
        }
        if (mappings.Keys.Any(name => !names.Contains(name))) throw new ImportFault(400, "invalid_request");

        // A bad date cannot inherit the prior workout. When a broken Enix row still
        // identifies a session, reject that session too instead of importing half of it.
        var broken = rows.Where(r => r.Start == null && r.ExternalId != null).Select(r => r.ExternalId).ToHashSet();
        var groups = new List<ImportGroup>();
        foreach (var recordsForSession in rows.GroupBy(r => Key(format, r)))
        {
            if (groups.Count == TrainingCsv.MaxWorkouts) throw TrainingCsv.TooLarge();
            var first = recordsForSession.First();
            var primary = Digest(recordsForSession.Key);
            // An Enix export keeps the source identity too. A second import from
            // FitNotes must not create another workout after the user changes zone.
            string[] keys = format == "enix" && first.Source is "fitnotes" or "liftosaur"
                ? [primary, Digest(Key(first.Source, first))] : [primary];
            var group = new ImportGroup(keys, recordsForSession.ToArray());
            if (group.First.Start.HasValue && broken.Contains(group.First.ExternalId))
                group.First.Errors.Add("inconsistent");
            group.Validate(format);
            groups.Add(group);
        }
        return new(format, movements.ToArray(), groups.ToArray());
    }

    private static string Digest(string key) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key)));

    // The source identity must survive reordering, remapping, unit conversion and later edits.
    private static string Key(string format, ImportRow row) => (format, row.Start) switch
    {
        ("enix", not null) when row.ExternalId != null => $"enix/{row.ExternalId:D}",
        ("liftosaur", DateTimeOffset instant) => FormattableString.Invariant($"liftosaur/{instant.UtcTicks}"),
        ("fitnotes", not null) => "fitnotes/" + row.SourceDay,
        _ => FormattableString.Invariant($"invalid/{row.Line}")
    };
}
