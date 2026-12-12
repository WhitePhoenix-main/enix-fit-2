using System.Globalization;
using EnixFit.Exercises;

namespace EnixFit.Training;

// A row is transient. Only validated workout data and the minimal replay report are stored.
internal sealed class ImportRow(int line)
{
    private static readonly CultureInfo Culture = CultureInfo.InvariantCulture;
    internal readonly HashSet<string> Errors = [];
    internal int Line => line;
    internal Guid? ExternalId { get; private set; }
    internal string Source { get; private set; } = "";
    internal string SourceDay { get; private set; } = "";
    internal DateTimeOffset? Start { get; private set; }
    internal DateTimeOffset? End { get; private set; }
    internal string Title { get; private set; } = "";
    internal string Group { get; private set; } = "";
    internal string Name { get; private set; } = "";
    internal int Entry { get; set; }
    internal int Index { get; private set; }
    internal Exercise? Movement { get; private set; }
    internal ImportSet Preview => new(line, Name, weight, reps, seconds, meters, warmup);
    internal WorkoutSet Completed(Guid id) => new(id, true, weight, reps, seconds, meters, null, rpe,
        warmup ? "warmup" : "work", "normal", "both", amrap, "regular", notes, []);

    private decimal? weight, meters, rpe;
    private int? reps, seconds;
    private bool warmup, amrap;
    private string notes = "", unit = "", load = "";

    internal static ImportRow Parse(CsvRow row, string format, int width, TimeZoneInfo zone, DateTimeOffset now)
    {
        var result = new ImportRow(row.Line) { Source = format };
        var cells = row.Cells;
        if (cells.Length != width)
        {
            result.Errors.Add("row");
            // Preserve a readable source key so a short record still invalidates its workout.
            cells = cells.Concat(Enumerable.Repeat("", width)).Take(width).ToArray();
        }
        switch (format)
        {
            case "enix": result.Enix(cells, zone); break;
            case "liftosaur": result.Liftosaur(cells); break;
            case "fitnotes": result.FitNotes(cells, zone); break;
            default: throw new ImportFault(400, "unknown_format");
        }
        if (result.Start == null || result.Start < DateTimeOffset.UnixEpoch || result.End == null ||
            result.End < result.Start || result.End > now.AddMinutes(5))
            result.Errors.Add("date");
        if (string.IsNullOrWhiteSpace(result.Title) || result.Title.Length > 100 || result.Title.Any(char.IsControl))
            result.Errors.Add("row");
        if (!ValidName(result.Name)) result.Errors.Add("exercise");
        if (result.notes.Length > 400 || result.notes.Any(c => char.IsControl(c) && c is not ('\r' or '\n' or '\t')))
            result.Errors.Add("row");
        if (result.reps == null && result.seconds == null && result.meters == null) result.Errors.Add("set");
        return result;
    }

    internal static bool ValidName(string name) =>
        !string.IsNullOrWhiteSpace(name) && name.Length <= 200 && !name.Any(char.IsControl);

    internal void Resolve(string target, IReadOnlyDictionary<string, Guid> mappings,
        IReadOnlyDictionary<Guid, Exercise> available)
    {
        if (weight is { } amount && unit != target)
        {
            if (unit is "kg" or "lb")
            {
                var converted = unit == "lb" ? amount * 0.45359237m : amount / 0.45359237m;
                weight = decimal.Round(converted, 3, MidpointRounding.AwayFromZero);
                if (weight > 99999.999m || amount != 0 && weight == 0) Errors.Add("number");
            }
            else
            {
                Errors.Add("unit");
                weight = null;
            }
        }
        if (!ValidName(Name)) return;
        if (!mappings.TryGetValue(Name, out var id)) Errors.Add("unmapped");
        else if (!available.TryGetValue(id, out var exercise) || load != "" && load != exercise.Load)
            Errors.Add("exercise");
        else
        {
            Movement = exercise;
            if (load == "" && exercise.Load == "bodyweight" && weight == 0) weight = null;
            if (!WorkoutRules.ValidSet(Completed(Guid.Empty), exercise.Load)) Errors.Add("set");
        }
    }

    private void Enix(string[] c, TimeZoneInfo zone)
    {
        if (c[0] != TrainingCsv.Version) Errors.Add("unsupported");
        if (Guid.TryParseExact(c[1], "D", out var id) && id != Guid.Empty) ExternalId = id;
        else Errors.Add("row");
        Start = Instant(c[2]);
        End = Instant(c[3]);
        Title = Text(c[4]);
        unit = c[5];
        if (unit is not ("kg" or "lb")) Errors.Add("unit");
        Source = c[16];
        Group = string.Join('/', unit, Source, c[17], c[2], c[3]);
        if (Source is not ("enix" or "liftosaur" or "fitnotes")) Errors.Add("unsupported");
        if (Source is "fitnotes" or "liftosaur" && (Start == null || End != Start)) Errors.Add("date");
        if (Source == "fitnotes")
        {
            // The original technical noon is not a recorded instant. Use the same
            // civil day in the receiving zone, even across the international date line.
            SourceDay = c[17];
            Start = End = ReferenceTime(SourceDay, zone, Start);
        }
        else if (c[17] != "") Errors.Add("inconsistent");
        Entry = Integer(c[6], 50, required: true) ?? 0;
        Name = Text(c[7]);
        load = c[8];
        if (load.Length == 0) Errors.Add("exercise");
        Index = Integer(c[9], 50, required: true) ?? 0;
        if (c[10] is not ("warmup" or "work")) Errors.Add("unsupported");
        warmup = c[10] == "warmup";
        weight = Number(c[11], 3);
        reps = Integer(c[12], 9999);
        seconds = Integer(c[13], 86400);
        meters = Number(c[14], 3, 999999.999m);
        if (meters == 0) Errors.Add("number");
        notes = Text(c[15]);
    }

    private void Liftosaur(string[] c)
    {
        Start = End = Instant(c[0]);
        Group = c[1];
        Title = string.IsNullOrWhiteSpace(c[2]) ? c[1] : c[2];
        if (string.IsNullOrWhiteSpace(Title)) Title = "Liftosaur";
        Name = c[3];
        if (c[4] is not ("1" or "0") || c[7] is not ("1" or "0")) Errors.Add("row");
        warmup = c[4] == "1";
        reps = Integer(c[6], 9999, required: true);
        amrap = c[7] == "1";
        rpe = Number(c[9], 1, 10m);
        if (rpe is { } effort && (effort < 1 || effort % 0.5m != 0)) Errors.Add("number");
        weight = Number(c[13], 3);
        unit = c[14];
        if ((unit != "" || weight != null) && unit is not ("kg" or "lb")) Errors.Add("unit");
        // A set timestamp is not the workout end. It can be days later for backfilled history.
        if (c[16] != "" && Instant(c[16]) == null) Errors.Add("time");
        if (c.Length == 25 && (c[20] != "" || c[21] != "" || c[22] is not ("" or "0") ||
            c[23] != "" || c[24] != ""))
            Errors.Add("unsupported");
        Index = line;
    }

    private DateTimeOffset? ReferenceTime(string value, TimeZoneInfo zone, DateTimeOffset? original = null)
    {
        if (DateOnly.TryParseExact(value, "yyyy-MM-dd", Culture, DateTimeStyles.None, out var date) &&
            date.Year is >= 1970 and <= 9998)
        {
            var noon = date.ToDateTime(new TimeOnly(12, 0));
            if (original.HasValue && (new DateTimeOffset(noon, TimeSpan.Zero) - original.Value).Duration() >
                TimeSpan.FromHours(14))
                Errors.Add("date");
            if (zone.IsInvalidTime(noon) || zone.IsAmbiguousTime(noon)) Errors.Add("time");
            else return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(noon, zone));
        }
        return null;
    }

    private void FitNotes(string[] c, TimeZoneInfo zone)
    {
        Start = End = ReferenceTime(c[0], zone);
        Title = "FitNotes " + c[0];
        Name = c[1];
        Group = SourceDay = c[0];
        if (c[3] != "" && c[4] != "") Errors.Add("unit");
        unit = c[4] == "" ? "kg" : "lb";
        weight = Number(c[4] == "" ? c[3] : c[4], 2);
        reps = Integer(c[5], 9999);
        var distance = Number(c[6], 2, 99999999.9m);
        if (distance != null)
        {
            var factor = c[7] switch
            {
                "m" => 1m,
                "km" => 1000m,
                "cm" => 0.01m,
                "in" => 0.0254m,
                "ft" => 0.3048m,
                "yd" => 0.9144m,
                "mi" => 1609.344m,
                _ => 0m
            };
            if (factor == 0) Errors.Add("unit");
            else
            {
                meters = decimal.Round(distance.Value * factor, 3, MidpointRounding.AwayFromZero);
                if (meters is <= 0 or > 999999.999m) Errors.Add("number");
            }
        }
        else if (c[7] != "") Errors.Add("unit");
        if (c[8] != "")
        {
            if (TimeSpan.TryParseExact(c[8], [@"mm\:ss", @"hh\:mm\:ss"], Culture, out var time) &&
                time.TotalSeconds > 0) seconds = (int)time.TotalSeconds;
            else Errors.Add("time");
        }
        notes = c[9];
        var kind = c[10];
        if (kind.Length is < 1 or > 4 || kind.Any(k => !"wrdt".Contains(k)) ||
            kind.Distinct().Count() != kind.Length ||
            kind.Contains('w') != weight.HasValue || kind.Contains('r') != reps.HasValue ||
            kind.Contains('d') != meters.HasValue || kind.Contains('t') != seconds.HasValue)
            Errors.Add("unsupported");
        Index = line;
    }

    private string Text(string value)
    {
        if (value.StartsWith(TrainingCsv.Prefix, StringComparison.Ordinal)) return value[TrainingCsv.Prefix.Length..];
        Errors.Add("row");
        return "";
    }

    private static DateTimeOffset? Instant(string text) =>
        (text.EndsWith('Z') || text.EndsWith("+00:00", StringComparison.Ordinal)) &&
        DateTimeOffset.TryParseExact(text, ["yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"],
            Culture, DateTimeStyles.AdjustToUniversal, out var value) &&
        value.Ticks % TimeSpan.TicksPerMillisecond == 0 ? value : null;

    private int? Integer(string text, int upper, bool required = false)
    {
        if (text == "" && !required) return null;
        if (int.TryParse(text, NumberStyles.None, Culture, out var value) && value >= 1 && value <= upper)
            return value;
        Errors.Add("number");
        return null;
    }

    private decimal? Number(string text, int digits, decimal upper = 99999.999m)
    {
        if (text == "") return null;
        var point = text.IndexOf('.');
        if (text.Length <= 16 && point != 0 && point != text.Length - 1 &&
            (point == -1 || text.Length - point - 1 <= digits) &&
            decimal.TryParse(text, NumberStyles.AllowDecimalPoint, Culture, out var value) && value <= upper)
            return value;
        Errors.Add("number");
        return null;
    }
}
