using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Training;

namespace EnixFit.Analytics;

internal sealed class StrengthHistory(bool compare)
{
    private readonly Dictionary<SeriesKey, Series> series = [];
    private readonly record struct SeriesKey(Guid Id, int Version, string Load, string Unit, string Side, string Gear);

    public void Add(WorkoutSession session, DateOnly date, ExerciseSnapshot exercise, WorkoutEntry entry,
        bool current, bool previous, bool throughCutoff)
    {
        var equipment = exercise.Equipment.Order(StringComparer.Ordinal).ToArray();
        var signature = string.Join('\0', equipment);
        foreach (var group in entry.Sets.Where(set => set.Kind == "work").GroupBy(set => set.Side))
        {
            if (!group.Any(set => set.Done)) continue;
            var key = new SeriesKey(exercise.ExerciseId, exercise.Version, exercise.Load, session.Unit, group.Key,
                signature);
            if (!series.TryGetValue(key, out var values))
                series.Add(key, values = new Series(key, exercise.Ru, exercise.En, equipment));
            var points = 0;
            var reps = 0;
            decimal? mass = null;
            var uniform = true;
            foreach (var set in group)
            {
                if (!set.Done || set.Role != "normal" || set.Amrap || set.Structure != "regular" ||
                    set.Segments.Length != 0 || set.DurationSeconds != null || set.DistanceMeters != null ||
                    set.Reps is not int count) continue;
                var point = new StrengthPoint(session.Id, session.Revision, date, set.Weight, count,
                    Estimate.Brzycki(exercise, set), session.Data.Recovery, session.Plan?.Deload == true,
                    entry.Id, set.Id);
                if (current) values.Points.Add(point);
                if (previous) values.Previous.Add(point);
                if (throughCutoff) values.Record(point);
                if (points > 0 && mass != set.Weight) uniform = false;
                points++;
                mass = set.Weight;
                reps += count;
            }
            if (current && compare)
                values.Observe(session, entry, mass, reps, points, uniform && points == group.Count());
        }
    }

    public StrengthSeries[] Build() =>
        series.Where(row => row.Value.Points.Count != 0 || row.Value.Previous.Count != 0)
            .OrderBy(row => row.Key.Id).ThenBy(row => row.Key.Version)
            .ThenBy(row => row.Key.Load, StringComparer.Ordinal).ThenBy(row => row.Key.Unit, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Side, StringComparer.Ordinal).ThenBy(row => row.Key.Gear, StringComparer.Ordinal)
            .Select(row => row.Value.Build(compare)).ToArray();

    private readonly record struct RepLoad(decimal? Weight);

    private sealed class Series(SeriesKey key, string ru, string en, string[] equipment)
    {
        public List<StrengthPoint> Points { get; } = [];
        public List<StrengthPoint> Previous { get; } = [];
        private readonly Dictionary<RepLoad, StrengthPoint> bestReps = [];
        private readonly List<Trial> recent = [];
        private StrengthPoint? heaviest;
        private StrengthPoint? estimate;

        // A tie keeps the earliest source in the authoritative stream, then the first set in entry order.
        public void Record(StrengthPoint point)
        {
            if (key.Load is not ("bodyweight" or "assisted") && point.Weight != null &&
                (heaviest == null || point.Weight > heaviest.Weight)) heaviest = point;
            if (point.Estimate != null && (estimate == null || point.Estimate > estimate.Estimate)) estimate = point;
            var load = new RepLoad(point.Weight);
            if (!bestReps.TryGetValue(load, out var prior) || point.Reps > prior.Reps) bestReps[load] = point;
        }

        public void Observe(WorkoutSession session, WorkoutEntry entry, decimal? weight, int reps, int count,
            bool uniform)
        {
            // Multiple entries with the same signature in a session are ambiguous, not separate sessions.
            if (recent.Count > 0 && recent[^1].SessionId == session.Id)
            {
                recent[^1] = recent[^1] with { Comparable = false };
                return;
            }
            if (recent.Count == 3) recent.RemoveAt(0);
            var plan = session.Plan;
            var item = plan?.Day.Items.FirstOrDefault(i => i.Id == entry.Id && i.ExerciseId == entry.ExerciseId);
            var target = plan?.Adjustments?.FirstOrDefault(t => t.ItemId == entry.Id);
            // A revision can remove a planned set and insert a different one
            // without changing the count, load or immutable plan snapshot.
            var work = entry.Sets.Where(s => s.Kind == "work");
            var comparable = uniform && (plan == null || (!plan.Deload && item != null &&
                item.Sets.Where(g => g.Kind == "work").Select(g => g.Id).SequenceEqual(work.Select(s => s.Id))));
            Guid[] positions = plan == null ? [] : work.Where(s => s.Side == key.Side).Select(s => s.Id).ToArray();
            recent.Add(new Trial(session.Id, comparable, weight, reps, count, entry.Group, plan?.Reference,
                plan?.Day.Id, item, positions, target, session.Data.Recovery));
        }

        private string Observation()
        {
            if (recent.Count < 3) return "insufficient";
            var first = recent[0];
            var second = recent[1];
            var third = recent[2];
            if (!first.Matches(second) || !second.Matches(third)) return "changed";
            if (first.Reps == second.Reps && second.Reps == third.Reps) return "steady";
            return first.Reps > second.Reps && second.Reps > third.Reps ? "decline" : "varied";
        }

        // E04-1 uses the exact three sessions behind the rep trend, never a separate window of rated sessions.
        private string? RecoveryObservation(string observation)
        {
            if (observation is not ("decline" or "steady" or "varied")) return null;
            if (recent.Any(trial => trial.Recovery is not (>= 1 and <= 5))) return "incomplete";
            return observation == "decline" && recent[0].Recovery > recent[1].Recovery &&
                recent[1].Recovery > recent[2].Recovery ? "bothDeclined" : "notBothDeclined";
        }

        public StrengthSeries Build(bool compare)
        {
            var records = new List<BestSet>();
            if (heaviest != null) records.Add(new("weight", heaviest));
            foreach (var best in bestReps.Values.OrderBy(point => point.Weight)) records.Add(new("reps", best));
            if (estimate != null) records.Add(new("estimate", estimate));
            var observation = compare ? Observation() : "disabled";
            return new(key.Id, key.Version, ru, en, key.Load, key.Unit, key.Side, equipment,
                [.. Points], [.. Previous], [.. records], observation)
            {
                RecoveryObservation = RecoveryObservation(observation)
            };
        }
    }

    // Occurrence IDs and weeks can change across repeated days. Compare the actual goals and any one-off target.
    private sealed record Trial(Guid SessionId, bool Comparable, decimal? Weight, int Reps, int Count, int Group,
        PlanReference? Plan, Guid? Day, PlanItem? Item, Guid[] Positions, AppliedTarget? Target, int? Recovery)
    {
        public bool Matches(Trial other)
        {
            if (!Comparable || !other.Comparable || Weight != other.Weight || Count != other.Count ||
                Group != other.Group) return false;
            if (Plan == null || other.Plan == null) return Plan == null && other.Plan == null;
            if (Plan.ProgramId != other.Plan.ProgramId || Plan.Version != other.Plan.Version || Day != other.Day ||
                Item == null || other.Item == null || Item.Id != other.Item.Id || !Positions.SequenceEqual(other.Positions) ||
                !Item.Sets.Where(g => g.Kind == "work").SequenceEqual(other.Item.Sets.Where(g => g.Kind == "work")))
                return false;
            if (Target == null || other.Target == null) return Target == null && other.Target == null;
            return Target.RuleVersion == other.Target.RuleVersion && Target.Weight == other.Target.Weight &&
                Target.Reps.SequenceEqual(other.Target.Reps);
        }
    }
}
