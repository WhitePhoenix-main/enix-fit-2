using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using EnixFit.Exercises;
using EnixFit.Training;
using Xunit;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed class ImportTests
{
    private static readonly DateTimeOffset Now = new(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
    internal const string Fit = "Date,Exercise,Category,Weight (kg),Weight (lbs),Reps,Distance,Distance Unit,Time,Notes,Kind";
    private const string Lift = "Workout DateTime,Program,Day Name,Exercise,Is Warmup Set?,Required Reps," +
        "Completed Reps,Is AMRAP?,Required RPE,Completed RPE,Log RPE?,Required Weight Value,Required Weight Unit," +
        "Completed Weight Value,Completed Weight Unit,Ask Weight?,Completed Reps Time,Target Muscles," +
        "Synergist Muscles,Notes";
    private const string Extra = ",Completed Reps Left,Required Set Time Seconds,Is Overflow Set Time?," +
        "Completed Set Time Seconds,Completed Set Time Left Seconds";
    private const string Weighted = "2025-01-03,Press,Chest,,100,8,,,,,wr";

    private static Exercise Movement(string name, string load)
    {
        var title = new ExerciseText(name, [], []);
        return new(Guid.NewGuid(), 1, title, title, [], [], [], "push", load, [], "", "", false);
    }

    private static ImportBatch Parse(string csv, params Exercise[] available)
    {
        var mappings = available.Select(e => new ImportMapping(e.En.Name, e.Id)).ToArray();
        return ImportBatch.Parse(new(csv, "UTC", "kg", mappings), TimeZoneInfo.Utc, available.ToDictionary(e => e.Id), Now);
    }

    [Theory]
    [InlineData("")]
    [InlineData(Fit)]
    [InlineData(Fit + "\n\"bad")]
    [InlineData(Fit + "\r\n\"name\"extra,data")]
    [InlineData(Fit + "\nname\"bad,more")]
    [InlineData(Fit + "\n\0")]
    public void InvalidCsvFailsBeforeAnyRowsBecomeEligible(string csv) =>
        Assert.Equal("invalid_csv", Assert.Throws<ImportFault>(() => TrainingCsv.Read(csv)).Code);

    [Fact]
    public void FormatDetectionUsesEveryColumnAndRecordsPhysicalLineNumbers()
    {
        var csv = "\uFEFF" + Fit + "\r\n" +
            "2025-01-03,\"Press, right\",Chest,1,,8,,,,\"line 1\r\nline \"\"2\"\"\",wr\r\n" + Weighted;
        var batch = Parse(csv, Movement("Press, right", "total"), Movement("Press", "total"));
        Assert.Equal("fitnotes", batch.Format);
        var group = Assert.Single(batch.Groups);
        Assert.False(group.Invalid);
        Assert.Equal(new[] { 2, 4 }, group.Rows.Select(r => r.Line));
        Assert.Equal("line 1\r\nline \"2\"", group.First.Completed(Guid.Empty).Notes);
        Assert.Equal(45.359m, group.Rows[1].Preview.Weight);
        Assert.Equal(12, group.First.Start!.Value.Hour);
        foreach (var header in new[] { Fit + ",extra", Fit.ToUpperInvariant(), Lift + ",one", "\"" + Fit + "\"" })
            Assert.Equal("unknown_format", Assert.Throws<ImportFault>(() => TrainingCsv.Read(header + "\nrow")).Code);
    }

    [Fact]
    public void BoundedUtf8AndCardinalityRejectOversizedInputs()
    {
        Assert.Equal(413, Assert.Throws<ImportFault>(() => TrainingCsv.Read(new string('щ', 524289))).Status);
        foreach (var quoted in new[] { false, true })
        {
            string Cell(int size) => Fit + "\n" + (quoted ? "\"" + new string('a', size) + "\"" : new string('a', size)) + ",";
            Assert.Equal(4096, Assert.Single(TrainingCsv.Read(Cell(4096)).Rows).Cells[0].Length);
            Assert.Equal("invalid_csv", Assert.Throws<ImportFault>(() => TrainingCsv.Read(Cell(4097))).Code);
        }
        var rows = string.Join('\n', Enumerable.Repeat(Weighted, 5000));
        Assert.Equal(5000, TrainingCsv.Read(Fit + "\n" + rows).Rows.Count);
        Assert.Equal(413, Assert.Throws<ImportFault>(() => TrainingCsv.Read(Fit + "\n" + rows + "\nx")).Status);
        Assert.Equal(413, Assert.Throws<ImportFault>(() => Parse(Fit + "\n" +
            string.Join('\n', Enumerable.Range(1, 251).Select(i => Weighted.Replace("Press", "Press" + i))))).Status);
        Assert.Equal(413, Assert.Throws<ImportFault>(() => Parse(Fit + "\n" +
            string.Join('\n', Enumerable.Repeat(Weighted.Replace("2025", "bad"), 501)))).Status);
        var many = Parse(Fit + "\n" + string.Join('\n', Enumerable.Repeat(Weighted, 51)), Movement("Press", "total"));
        Assert.Contains("limit", Assert.Single(many.Groups).Rows[^1].Errors);
    }

    [Fact]
    public void FitNotesGroupingUnitsKindsAndMalformedRowsAreExplicit()
    {
        var batch = Parse(Fit + "\n" + string.Join('\n',
            "2025-01-03,Walk,Cardio,,,,1.25,mi,01:02:03,,dt",
            "2025-01-03,Walk,Cardio,,,,20,ft,02:23,,dt",
            "2025-01-04,Press,Chest,1,2,4,,,,,wr",
            "2025-01-04,Press,Chest,1.001,,4,,,,,wr",
            "2025-01-05,Walk,Cardio,,,,10,in,01:60,,dt",
            "2025-01-05,Walk,Cardio,,,,10,unknown,01:00,,dt",
            "2025-01-06,Walk,Cardio,,,,,,01:00,,unknown",
            "2025-01-07,Walk,Cardio,,,,1,km,01:00,,dt",
            "2025-01-07,Walk",
            "2025-01-02,Walk,Cardio,,,,1,km,01:00,,dt",
            "broken,Walk,Cardio,,,,1,km,01:00,,dt",
            "broken,Walk,Cardio,,,,1,km,01:00,,dt"), Movement("Walk", "bodyweight"), Movement("Press", "total"));
        var groups = batch.Groups;
        Assert.Equal(8, groups.Length);
        Assert.False(groups[0].Invalid);
        Assert.Equal(2011.68m, groups[0].First.Preview.DistanceMeters);
        Assert.Equal(3723, groups[0].First.Preview.DurationSeconds);
        Assert.Equal(6.096m, groups[0].Rows[1].Preview.DistanceMeters);
        Assert.Equal(143, groups[0].Rows[1].Preview.DurationSeconds);
        Assert.Contains("unit", groups[1].First.Errors);
        Assert.Contains("number", groups[1].Rows[1].Errors);
        Assert.Contains("time", groups[2].First.Errors);
        Assert.Contains("unit", groups[2].Rows[1].Errors);
        Assert.Contains("unsupported", groups[3].First.Errors);
        Assert.Contains("row", groups[4].Rows[1].Errors);
        Assert.Contains("inconsistent", groups[5].First.Errors);
        Assert.All(groups[6..], g => Assert.Contains("date", g.First.Errors));
        var regrouped = Parse(Fit + "\n" + Weighted + "\n2025-01-03,Walk,Cardio,,,,1,km,01:00,,dt\n" + Weighted);
        Assert.Contains("inconsistent", Assert.Single(regrouped.Groups).Rows[^1].Errors);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void BothLiftosaurHeadersUseOnlyFactsAndRejectMissingOrComplexSets(bool extended)
    {
        var header = extended ? Lift + Extra : Lift;
        const string row = "2025-05-04T06:00:00.123Z,Block,Day,\"Press, left\",1,9,7,1,9,8.5,1,120,kg,20,lb," +
            "0,2025-05-05T05:10:02Z,\"Chest,Delts\",,";
        var extra = extended ? ",,,0,," : "";
        var movement = Movement("Press, left", "total");
        var batch = Parse(header + "\n" + row + extra, movement);
        var group = Assert.Single(batch.Groups);
        Assert.False(group.Invalid);
        Assert.Equal("liftosaur", batch.Format);
        Assert.Equal(group.First.Start, group.First.End);
        var fact = group.First.Completed(Guid.NewGuid());
        Assert.Equal(7, fact.Reps);
        Assert.Equal(9.072m, fact.Weight);
        Assert.Equal("warmup", fact.Kind);
        Assert.True(fact.Amrap);
        Assert.Equal(8.5m, fact.Rpe);
        foreach (var malformed in new[] { row.Replace(",9,7,", ",9,,"), row.Replace("20,lb", ","),
            row.Replace("20,lb", "20,stone"), row.Replace(".123Z", "") })
            Assert.True(Assert.Single(Parse(header + "\n" + malformed + extra, movement).Groups).Invalid);
        if (extended)
            Assert.Contains("unsupported", Parse(header + "\n" + row + ",,,0,90,", movement).Groups[0].First.Errors);
    }

    [Fact]
    public void VerifiedLocalLiftosaurDemoIfProvidedMatchesAllTwentyColumns()
    {
        var path = Environment.GetEnvironmentVariable("ENIX_LIFTOSAUR_EXAMPLE");
        if (string.IsNullOrEmpty(path)) return;
        using var stream = File.OpenRead(path);
        Assert.Equal("AA02394DCE15A86AE220D2EA4EFBC19FDC7CB417EC2644F88D2AF7668528F371",
            Convert.ToHexString(SHA256.HashData(stream)));
        stream.Position = 0;
        using var zip = new ZipArchive(stream, ZipArchiveMode.Read);
        using var reader = new StreamReader(zip.GetEntry("liftosaur_example.csv")!.Open());
        var csv = reader.ReadToEnd();
        var first = Parse(csv);
        Assert.Equal(7, first.Movements.Length);
        var catalog = first.Movements.Select(n => Movement(n, n == "Chin Up" ? "bodyweight" : "total")).ToArray();
        var result = Parse(csv, catalog);
        Assert.Equal(3, result.Groups.Length);
        Assert.Equal(34, result.Groups.Sum(g => g.Rows.Length));
        Assert.All(result.Groups, g => Assert.False(g.Invalid));
    }

    [Fact]
    public void EnixCsvPreservesUnknownDurationAndTheFitNotesCivilDayAcrossTimeZones()
    {
        var movement = Movement("Press", "total");
        var input = new ImportRequest(Fit + "\n" + Weighted, "Pacific/Kiritimati", "kg",
            [new("Press", movement.Id)]);
        var available = new Dictionary<Guid, Exercise> { [movement.Id] = movement };
        var owner = Guid.NewGuid();
        ImportBatch Read(ImportRequest request) =>
            ImportBatch.Parse(request, TimeZoneInfo.FindSystemTimeZoneById(request.TimeZone), available, Now);
        var original = Assert.Single(Read(input).Groups).Materialize(owner, input).ToSession();
        var archive = TrainingArchiveReader.Format([original], 5000);
        var csv = Encoding.UTF8.GetString(archive.Csv);
        var target = input with { Csv = csv, TimeZone = "America/New_York" };
        var group = Assert.Single(Read(target).Groups);
        Assert.False(group.Invalid);
        var moved = group.Materialize(owner, target).ToSession();
        Assert.Equal("fitnotes", moved.ImportSource);
        Assert.Equal(new DateTimeOffset(2025, 1, 3, 17, 0, 0, TimeSpan.Zero), moved.StartedAt);
        Assert.Equal(moved.StartedAt, moved.FinishedAt);
        var again = Encoding.UTF8.GetString(TrainingArchiveReader.Format([moved], 5000).Csv);
        Assert.Equal("2025-01-03", Assert.Single(TrainingCsv.Read(again).Rows).Cells[17]);
        var wrongDay = csv.Replace("2025-01-03", "2024-12-01");
        Assert.True(Assert.Single(Read(target with { Csv = wrongDay }).Groups).Invalid);
        var lifted = original with { ImportSource = "liftosaur" };
        var fromLift = Encoding.UTF8.GetString(TrainingArchiveReader.Format([lifted], 5000).Csv);
        var preserved = Assert.Single(Read(target with { Csv = fromLift }).Groups);
        Assert.False(preserved.Invalid);
        Assert.Equal("liftosaur", preserved.First.Source);
        Assert.Equal(original.StartedAt, preserved.First.Start);
        var forged = lifted with { FinishedAt = lifted.StartedAt.AddMinutes(1) };
        var bad = Encoding.UTF8.GetString(TrainingArchiveReader.Format([forged], 5000).Csv);
        Assert.Contains("date", Assert.Single(Read(target with { Csv = bad }).Groups).First.Errors);
    }

    [Fact]
    public void ExportQuotesEveryTextFieldAndRoundTripsOnlyCompletedRegularSets()
    {
        var exercise = Movement("＠Exercise, \"A\"", "total");
        string[] formulas = ["=x", "+x", "-x", "@x", " \t\r\n=x", "＝x", "＋x", "－x", "＠x", "\";=x", "txt:x"];
        var sets = formulas.Select(n => ExampleSet() with { Reps = 3, Weight = 4.5m, Done = true, Notes = n }).ToArray();
        var drop = ExampleSet() with { Done = true, Structure = "drop", Segments = [new(4m, 4, 0), new(3m, 2, 1)] };
        var entry = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "", [.. sets, ExampleSet(), drop]);
        var snapshot = new ExerciseSnapshot(entry.Id, exercise.Id, 1, "", exercise.En.Name, "total", [], [], []);
        var workout = new WorkoutSession(Guid.NewGuid(), 1, "completed", Now.AddMinutes(-20), Now, null,
            0, "UTC", "kg", null, new("=Test", "private", [entry], null, 0), [snapshot]);
        var archive = TrainingArchiveReader.Format([workout, workout with { Status = "paused" }], 100_000);
        Assert.Equal(formulas.Length, archive.ExportedSets);
        Assert.Equal(formulas.Length + 4, archive.OmittedSets);
        Assert.Throws<InvalidDataException>(() => TrainingArchiveReader.Format([workout], archive.Csv.Length - 1));
        var csv = Encoding.UTF8.GetString(archive.Csv);
        Assert.DoesNotContain("private", csv);
        Assert.All(TrainingCsv.Read(csv).Rows, row =>
        {
            foreach (var index in new[] { 4, 7, 15 }) Assert.StartsWith("txt:", row.Cells[index]);
        });
        var group = Assert.Single(Parse(csv, exercise).Groups);
        Assert.False(group.Invalid);
        Assert.Equal(formulas, group.Rows.Select(r => r.Completed(Guid.Empty).Notes));
        Assert.Equal("=Test", group.First.Title);
        Assert.Equal(exercise.En.Name, group.First.Name);
        Assert.Equal(workout.StartedAt, group.First.Start);
        Assert.Equal(workout.FinishedAt, group.First.End);
        var wrong = Assert.Single(Parse(csv, Movement(exercise.En.Name, "perDumbbell")).Groups);
        Assert.Contains("exercise", wrong.First.Errors);
    }
}
