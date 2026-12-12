namespace EnixFit.Body;

internal static class BodyRules
{
    public static bool ValidDate(DateOnly date) => date.Year is >= 1970 and <= 9998;

    private static bool ValidMetric(string? key) => key is "weight" or "fat" ||
        Guid.TryParseExact(key, "D", out var id) && id != Guid.Empty && id.ToString("D") == key;

    private static bool ValidValue(BodyCommand command)
    {
        if (command.Value is not decimal value || decimal.Round(value, 3) != value ||
            !ValidMetric(command.Metric)) return false;
        if (command.Metric == "fat") return command.Unit == "percent" && value is >= 0 and <= 100;
        return value is > 0 and <= 9999.999m && (command.Metric == "weight"
            ? command.Unit is "kg" or "lb" : command.Unit is "cm" or "in");
    }

    public static bool ValidCommand(BodyCommand command)
    {
        if (command.OperationId == Guid.Empty || command.BaseRevision < 0 || command.Id == Guid.Empty)
            return false;
        if (command.Action == "addMetric")
            return command.Id == null && command.Date == null && command.Metric == null &&
                command.Value == null && command.Unit == null && command.Name != null &&
                command.Name.Trim().Length is >= 1 and <= 48 && !command.Name.Any(char.IsControl);
        if (command.Name != null) return false;
        return command.Action switch
        {
            "addEntry" or "editEntry" => command.Id.HasValue == (command.Action == "editEntry") &&
                command.Date is { } date && ValidDate(date) && ValidValue(command),
            "removeEntry" => command.Id.HasValue && command.Date == null && command.Metric == null &&
                command.Value == null && command.Unit == null,
            "setGoal" => command.Id == null && command.Date == null && ValidValue(command),
            "clearGoal" => command.Id == null && command.Date == null && ValidMetric(command.Metric) &&
                command.Value == null && command.Unit == null,
            _ => false
        };
    }
}
