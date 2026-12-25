using System.Text.Json;
using System.Text.Json.Serialization;

namespace EnixFit.Exercises;

internal sealed class EditorialCatalog
{
    private readonly HashSet<Guid> identifiers = [];
    public IReadOnlyList<Exercise> Exercises { get; }
    public bool Contains(Guid id) => identifiers.Contains(id);

    public static EditorialCatalog Load()
    {
        using var source = typeof(EditorialCatalog).Assembly
            .GetManifestResourceStream("EnixFit.Exercises.Content.exercises.json")
            ?? throw new InvalidDataException("Missing editorial exercise catalog.");
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
            RespectNullableAnnotations = true,
            AllowDuplicateProperties = false
        };
        return new(JsonSerializer.Deserialize<Exercise[]>(source, options) ?? []);
    }

    internal EditorialCatalog(Exercise[] entries)
    {
        if (entries.Length == 0 || entries.Any(row => row is null ||
            row.Id == Guid.Empty || !identifiers.Add(row.Id)))
            throw new InvalidDataException("Expected a non-empty catalog with unique exercise IDs.");

        var media = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in entries)
        {
            if (row.Custom || row.Version < 1 || !ValidTranslation(row.Ru) || !ValidTranslation(row.En) ||
                row.Primary is not { Length: > 0 } || row.Secondary is null ||
                !ValidKeys([.. row.Primary, .. row.Secondary], ExerciseRules.IsMuscle) ||
                row.Equipment is not { Length: > 0 } || !ValidKeys(row.Equipment, ExerciseRules.IsEquipment) ||
                !ExerciseRules.IsMovement(row.Movement) || !ExerciseRules.IsLoad(row.Load) ||
                row.Alternatives is not { Length: > 0 } || row.Alternatives.Any(id => id == row.Id || !Contains(id)) ||
                row.Alternatives.Distinct().Count() != row.Alternatives.Length ||
                row.Media is not ("squat" or "goblet" or "pushup" or "kneePushup" or "bench" or
                    "dumbbellBench" or "dumbbellCurl" or "barbellCurl" or "barbellRow" or "dumbbellRow" or
                    "latPulldown" or "pullup" or "romanianDeadlift" or "dumbbellRdl") || !media.Add(row.Media) ||
                !Uri.TryCreate(row.Source, UriKind.Absolute, out var source) || source.Scheme != Uri.UriSchemeHttps ||
                source.UserInfo.Length != 0)
                throw new InvalidDataException($"Invalid exercise metadata for {row.Id}.");
        }
        Exercises = entries;
    }

    private static bool ValidKeys(string[] keys, Func<string, bool> predicate) =>
        keys.All(predicate) && keys.Distinct().Count() == keys.Length;

    private static bool ValidTranslation(ExerciseText text) =>
        text != null && ExerciseRules.IsName(text.Name, 100) &&
        text.Steps is { Length: > 0 } && text.Mistakes is { Length: > 0 } &&
        text.Steps.Concat(text.Mistakes).All(line => !string.IsNullOrWhiteSpace(line) && ExerciseRules.IsText(line, 1200));
}
