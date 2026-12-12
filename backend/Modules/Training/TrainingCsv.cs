using System.Text;

namespace EnixFit.Training;

internal sealed record CsvRow(int Line, string[] Cells);

internal static class TrainingCsv
{
    internal const int MaxBytes = 1_048_576;
    internal const int MaxRows = 5000;
    internal const int MaxWorkouts = 500;
    internal const int MaxMovements = 250;
    internal const string Version = "ENIX-FIT-1";
    internal const string Prefix = "txt:";
    internal const string Header = "format,session_id,start_utc,end_utc,workout_title,unit,entry_index," +
        "exercise_title,load,set_index,kind,weight,reps,duration_seconds,distance_meters,set_notes,source,source_day";
    internal const string FitNotes = "Date,Exercise,Category,Weight (kg),Weight (lbs),Reps,Distance,Distance Unit," +
        "Time,Notes,Kind";
    internal const string Liftosaur = "Workout DateTime,Program,Day Name,Exercise,Is Warmup Set?,Required Reps," +
        "Completed Reps,Is AMRAP?,Required RPE,Completed RPE,Log RPE?,Required Weight Value,Required Weight Unit," +
        "Completed Weight Value,Completed Weight Unit,Ask Weight?,Completed Reps Time,Target Muscles," +
        "Synergist Muscles,Notes";
    internal const string LiftosaurExtended = Liftosaur + ",Completed Reps Left,Required Set Time Seconds," +
        "Is Overflow Set Time?,Completed Set Time Seconds,Completed Set Time Left Seconds";

    internal static ImportFault TooLarge() => new(413, "payload_too_large");
    private static ImportFault Invalid() => new(400, "invalid_csv");

    internal static (string Format, int Width, List<CsvRow> Rows) Read(string csv)
    {
        if (csv.Length > MaxBytes || Encoding.UTF8.GetByteCount(csv) > MaxBytes) throw TooLarge();
        if (csv.Contains('\0')) throw Invalid();
        var index = csv.StartsWith('\uFEFF') ? 1 : 0;
        var line = 1;
        var rows = new List<CsvRow>();
        var cells = new List<string>();
        var cell = new StringBuilder();
        // A delimiter or line break may close a quoted field only after its closing quote.
        // Count physical lines inside fields to report the original line of each record.
        while (index < csv.Length)
        {
            var start = line;
            cells.Clear();
            while (true)
            {
                if (cells.Count == 32) throw Invalid();
                cell.Clear();
                var quoted = index < csv.Length && csv[index] == '"';
                if (quoted) index++;
                while (index < csv.Length)
                {
                    var c = csv[index];
                    if (c == '"')
                    {
                        if (!quoted) throw Invalid();
                        index++;
                        if (index < csv.Length && csv[index] == '"')
                        {
                            if (cell.Length >= 4096) throw Invalid();
                            cell.Append('"');
                            index++;
                            continue;
                        }
                        quoted = false;
                        break;
                    }
                    if (!quoted && c is ',' or '\r' or '\n') break;
                    if (cell.Length >= 4096) throw Invalid();
                    if (c == '\r' || c == '\n' && csv[index - 1] != '\r') line++;
                    cell.Append(c);
                    index++;
                }
                if (quoted) throw Invalid();
                cells.Add(cell.ToString());
                if (index == csv.Length) break;
                var separator = csv[index++];
                if (separator == ',') continue;
                if (separator is not ('\r' or '\n')) throw Invalid();
                if (separator == '\r' && index < csv.Length && csv[index] == '\n') index++;
                line++;
                break;
            }
            if (rows.Count > MaxRows) throw TooLarge();
            rows.Add(new(start, cells.ToArray()));
        }
        if (rows.Count == 0) throw Invalid();
        var fields = rows[0].Cells;
        var format = fields.SequenceEqual(Header.Split(',')) ? "enix"
            : fields.SequenceEqual(FitNotes.Split(',')) ? "fitnotes"
            : fields.SequenceEqual(Liftosaur.Split(',')) || fields.SequenceEqual(LiftosaurExtended.Split(','))
                ? "liftosaur" : throw new ImportFault(400, "unknown_format");
        if (rows.Count == 1) throw Invalid();
        rows.RemoveAt(0);
        if (format == "enix" && rows.Any(row => row.Cells[0] is not ("" or Version)))
            throw new ImportFault(400, "unknown_format");
        return (format, fields.Length, rows);
    }
}
