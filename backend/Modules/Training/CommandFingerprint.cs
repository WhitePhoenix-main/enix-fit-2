using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace EnixFit.Training;

internal static class CommandFingerprint
{
    // Hash the typed command so property order, whitespace, equivalent offsets and
    // decimal spellings (2.50 vs 2.5) don't create a false idempotency conflict.
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        Converters = { new CanonicalDecimal() }
    };

    public static byte[] Compute(WorkoutCommand command)
    {
        var normalized = command with
        {
            Data = command.Data with { RestUntil = command.Data.RestUntil?.ToUniversalTime() }
        };
        return SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(normalized, Options));
    }

    private sealed class CanonicalDecimal : JsonConverter<decimal>
    {
        public override decimal Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
            reader.GetDecimal();

        public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options) =>
            writer.WriteRawValue(value.ToString("G29", CultureInfo.InvariantCulture));
    }
}
