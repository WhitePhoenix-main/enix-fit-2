using EnixFit.Training;

namespace EnixFit.Analytics;

// One authoritative revision per completed session, streamed by StartedAt UTC then Id.
// The two inclusive date windows are independent and may overlap.
public sealed class AnalyticsCalculator(Guid owner, DateOnly from, DateOnly to, DateOnly? compareFrom,
    DateOnly? compareTo)
{
    public const string RuleVersion = "ENIX-STATS-01";

    private readonly PeriodTotals current = new(from, to);
    private readonly PeriodTotals? previous = compareFrom is { } start && compareTo is { } end ? new(start, end) : null;
    private readonly StrengthHistory strength = new(compareFrom.HasValue && compareTo.HasValue);

    public void Add(WorkoutSession session)
    {
        if (session.Status != "completed" || session.FinishedAt is not { } finished) return;
        var local = TimeZoneInfo.ConvertTime(session.StartedAt, TimeZoneInfo.FindSystemTimeZoneById(session.TimeZone));
        var date = DateOnly.FromDateTime(local.DateTime);
        var inCurrent = current.Contains(date);
        var inPrevious = previous?.Contains(date) == true;
        var throughCutoff = date <= current.To;
        if (!throughCutoff && !inPrevious) return;

        var snapshots = session.Snapshots.ToDictionary(snapshot => snapshot.EntryId);
        var work = 0;
        var warmup = 0;
        foreach (var entry in session.Data.Entries)
        {
            if (!snapshots.TryGetValue(entry.Id, out var snapshot) || snapshot.ExerciseId != entry.ExerciseId)
                throw new InvalidDataException("A workout entry has no matching exercise snapshot.");
            if (inCurrent || inPrevious)
            {
                var marked = entry.Sets.Where(set => set.Done).ToArray();
                var count = marked.Count(set => set.Kind == "work");
                work += count;
                warmup += marked.Length - count;
                if (inCurrent) current.Add(session, snapshot, marked, count);
                if (inPrevious) previous!.Add(session, snapshot, marked, count);
            }
            strength.Add(session, date, snapshot, entry, inCurrent, inPrevious, throughCutoff);
        }

        if (!inCurrent && !inPrevious) return;
        var durationUnknown = session.ImportSource is "fitnotes" or "liftosaur";
        var duration = durationUnknown ? 0 :
            Math.Max(0, (finished - session.StartedAt).Ticks / TimeSpan.TicksPerMillisecond - session.PausedMs);
        var activity = new ActivitySession(session.Id, session.Revision, date, session.Data.Title, duration, work, warmup,
            session.Data.Recovery, session.Plan?.Deload == true)
        {
            DurationUnknown = durationUnknown
        };
        if (inCurrent) current.Workouts.Add(activity);
        if (inPrevious) previous!.Workouts.Add(activity);
    }

    public AnalyticsReport Finish() => new(owner, RuleVersion, current.Build(), previous?.Build(), strength.Build());
}

internal sealed class PeriodTotals(DateOnly from, DateOnly to)
{
    private readonly Dictionary<(string Load, string Unit), Volume> volumes = [];
    private readonly Dictionary<string, Muscle> muscles = new(StringComparer.Ordinal);
    private readonly Dictionary<(string Scale, decimal Value), Effort> effort = [];
    public DateOnly To => to;
    public List<ActivitySession> Workouts { get; } = [];
    public bool Contains(DateOnly date) => date >= from && date <= to;

    public void Add(WorkoutSession session, ExerciseSnapshot snapshot, WorkoutSet[] marked, int workCount)
    {
        if (marked.Length == 0) return;
        var key = (snapshot.Load, snapshot.Load == "bodyweight" ? "none" : session.Unit);
        if (!volumes.TryGetValue(key, out var volume)) volumes.Add(key, volume = new Volume());
        volume.Include(session.Id);
        foreach (var set in marked)
        {
            volume.Add(set, snapshot.Load is "total" or "perDumbbell" or "added");
            if (set.Kind != "work") continue;
            CountEffort("rir", set.Rir, session.Id);
            CountEffort("rpe", set.Rpe, session.Id);
        }

        if (workCount == 0) return;
        foreach (var keyName in snapshot.Primary.Distinct(StringComparer.Ordinal))
            MuscleFor(keyName, session.Id).Direct += workCount;
        foreach (var keyName in snapshot.Secondary.Except(snapshot.Primary, StringComparer.Ordinal))
            MuscleFor(keyName, session.Id).Indirect += workCount;
    }

    private Muscle MuscleFor(string key, Guid sessionId)
    {
        if (!muscles.TryGetValue(key, out var muscle)) muscles.Add(key, muscle = new Muscle());
        muscle.Include(sessionId);
        return muscle;
    }

    private void CountEffort(string scale, decimal? value, Guid sessionId)
    {
        if (value is not decimal actual) return;
        var key = (scale, actual);
        if (!effort.TryGetValue(key, out var bin)) effort.Add(key, bin = new Effort());
        bin.Count++;
        bin.Include(sessionId);
    }

    public ProgressPeriod Build()
    {
        var days = Workouts.GroupBy(w => w.Date).OrderBy(g => g.Key)
            .Select(g => new ActivityDay(g.Key, g.Count(), g.Sum(w => w.DurationMs),
                g.Sum(w => w.WorkSets), g.Sum(w => w.WarmupSets))).ToArray();
        return new(from, to, Workouts.Count, days.Length, Workouts.Sum(w => w.DurationMs),
            Workouts.Sum(w => w.WorkSets), Workouts.Sum(w => w.WarmupSets),
            Workouts.Average(w => (decimal?)w.Recovery), Workouts.Count(w => w.Recovery.HasValue), days, [.. Workouts],
            volumes.OrderBy(v => v.Key.Load, StringComparer.Ordinal).ThenBy(v => v.Key.Unit, StringComparer.Ordinal)
                .Select(v => v.Value.Row(v.Key.Load, v.Key.Unit)).ToArray(),
            muscles.OrderBy(m => m.Key, StringComparer.Ordinal).Select(m => new MuscleRow(m.Key, m.Value.Direct,
                m.Value.Indirect, m.Value.Sessions.Count, [.. m.Value.Sessions])).ToArray(),
            effort.OrderBy(b => b.Key.Scale, StringComparer.Ordinal).ThenBy(b => b.Key.Value)
                .Select(b => new EffortBin(b.Key.Scale, b.Key.Value, b.Value.Count, [.. b.Value.Sessions])).ToArray());
    }

    // All contributions of a single session arrive together, in stream order.
    private abstract class Sources
    {
        public List<Guid> Sessions { get; } = [];
        public void Include(Guid sessionId)
        {
            if (Sessions.Count == 0 || Sessions[^1] != sessionId) Sessions.Add(sessionId);
        }
    }

    private sealed class Muscle : Sources
    {
        public int Direct { get; set; }
        public int Indirect { get; set; }
    }

    private sealed class Effort : Sources
    {
        public int Count { get; set; }
    }

    private sealed class Volume : Sources
    {
        private decimal? work;
        private decimal? warmup;
        private int workSets;
        private int warmupSets;
        private long reps;
        private long seconds;
        private decimal meters;

        public void Add(WorkoutSet set, bool external)
        {
            var working = set.Kind == "work";
            if (working) workSets++;
            else warmupSets++;
            if (set.Structure != "regular")
            {
                foreach (var segment in set.Segments) AddReps(segment.Reps, segment.Weight, working, external);
                return;
            }
            if (set.Reps is int count) AddReps(count, set.Weight, working, external);
            if (!working) return;
            seconds += set.DurationSeconds ?? 0;
            meters += set.DistanceMeters ?? 0;
        }

        private void AddReps(int count, decimal? weight, bool working, bool external)
        {
            if (working) reps += count;
            if (!external || weight is not decimal mass) return;
            if (working) work = (work ?? 0) + mass * count;
            else warmup = (warmup ?? 0) + mass * count;
        }

        public VolumeRow Row(string load, string unit) =>
            new(load, unit, work, warmup, workSets, warmupSets, reps, seconds, meters, [.. Sessions]);
    }
}
