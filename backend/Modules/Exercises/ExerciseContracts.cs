using System.Text.Json.Serialization;

namespace EnixFit.Exercises;

public sealed record Library(Guid UserId, Exercise[] Exercises, Gym[] Gyms, ExerciseNote[] Notes);

public sealed record ExerciseText(string Name, string[] Steps, string[] Mistakes);

public sealed record Exercise(Guid Id, [property: JsonNumberHandling(JsonNumberHandling.Strict)] int Version,
    ExerciseText Ru, ExerciseText En,
    string[] Primary, string[] Secondary, string[] Equipment, string Movement, string Load,
    Guid[] Alternatives, string Media, string Source, bool Custom)
{
    internal static Exercise From(CustomExercise row)
    {
        var text = new ExerciseText(row.Name, row.Instructions.Length == 0 ? [] : [row.Instructions], []);
        return new(row.Id, 1, text, text, [row.Muscle], [], [row.Equipment], row.Movement,
            row.Load, [], "", "", true);
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record NewExercise(string Name, string Muscle, string Equipment, string Movement,
    string Load, string Instructions)
{
    internal bool IsValid() =>
        ExerciseRules.IsName(Name, 100) && ExerciseRules.IsText(Instructions, 1200) &&
        ExerciseRules.IsMuscle(Muscle) && ExerciseRules.IsEquipment(Equipment) &&
        ExerciseRules.IsMovement(Movement) && ExerciseRules.IsLoad(Load);
}

public sealed record ExerciseNote(Guid ExerciseId, string Text);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SaveNote(string Text);

public sealed record Gym(Guid Id, string Name, GymItem[] Items)
{
    internal static Gym From(GymProfile row) =>
        new(row.Id, row.Name, row.Items.OrderBy(item => item.Position)
            .Select(item => new GymItem(item.Equipment, item.Unit, item.Weights)).ToArray());
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GymItem(string Equipment, string Unit,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] decimal[] Weights)
{
    internal bool IsValid() =>
        ExerciseRules.IsEquipment(Equipment) && Unit is "kg" or "lb" &&
        Weights is { Length: <= 60 } &&
        Weights.All(value => value is > 0 and <= 99999.999m && decimal.Round(value, 3) == value) &&
        Weights.Distinct().Count() == Weights.Length;
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record NewGym(string Name, GymItem[] Items)
{
    internal bool IsValid() => ExerciseRules.IsName(Name, 80) && Items is { Length: >= 1 and <= 9 } &&
        Items.All(item => item is not null && item.IsValid()) &&
        Items.Select(item => item.Equipment).Distinct().Count() == Items.Length;
}

internal static class ExerciseRules
{
    public static bool IsName(string value, int maxLength) =>
        !string.IsNullOrWhiteSpace(value) && value.Trim().Length <= maxLength && !value.Any(char.IsControl);

    public static bool IsText(string value, int maxLength) => value != null && value.Length <= maxLength &&
        !value.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    public static bool IsMuscle(string key) => key is "chest" or "triceps" or "biceps" or "frontDelts" or "back"
        or "abs" or "glutes" or "quads" or "hamstrings" or "calves" or "forearms" or "adductors" or "lowerBack"
        or "brachialis" or "shoulders";

    public static bool IsEquipment(string key) => key is "none" or "dumbbell" or "barbell" or "bench"
        or "machine" or "cable" or "pullupBar" or "kettlebell" or "band";

    public static bool IsMovement(string key) => key is "squat" or "horizontalPush" or "curl" or "pull"
        or "horizontalPull" or "verticalPull" or "press" or "hinge" or "other";

    public static bool IsLoad(string key) => key is "bodyweight" or "perDumbbell" or "total" or "added" or "assisted";
}
