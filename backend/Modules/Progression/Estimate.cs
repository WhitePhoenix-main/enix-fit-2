using EnixFit.Training;

namespace EnixFit.Progression;

public static class Estimate
{
    private static readonly Guid BenchPress = new("00000004-0000-4000-8000-000000000005");

    public static decimal? Brzycki(ExerciseSnapshot exercise, WorkoutSet set)
    {
        if (exercise.ExerciseId != BenchPress || exercise.Version != 1 || exercise.Load != "total" ||
            !EnixEngine.RegularWork(set) || set.Rir != 0 || set.Weight is not (> 0 and <= 99999.999m) ||
            set.Reps is not (>= 2 and <= 10)) return null;

        return decimal.Round(set.Weight.Value * 36 / (37 - set.Reps.Value), 1, MidpointRounding.AwayFromZero);
    }
}
