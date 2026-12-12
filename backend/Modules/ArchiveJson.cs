using System.Text.Json;

namespace EnixFit;

// Compiled into the exporting modules. Keep each EF reader strictly sequential: a single
// database transaction cannot run two async collection enumerators at the same time.
internal sealed class ArchiveJson(Stream output, CancellationToken token) : IAsyncDisposable
{
    private readonly Utf8JsonWriter writer = new(output);

    public void Start() => writer.WriteStartObject();

    public void Value<T>(string name, T value)
    {
        writer.WritePropertyName(name);
        JsonSerializer.Serialize(writer, value, JsonSerializerOptions.Web);
    }

    public async Task RowsAsync<T>(string name, IAsyncEnumerable<T> rows)
    {
        writer.WriteStartArray(name);
        await foreach (var row in rows.WithCancellation(token))
        {
            JsonSerializer.Serialize(writer, row, JsonSerializerOptions.Web);
            if (writer.BytesPending >= 64 * 1024) await writer.FlushAsync(token);
        }
        writer.WriteEndArray();
    }

    public async Task FinishAsync()
    {
        writer.WriteEndObject();
        await writer.FlushAsync(token);
    }

    public ValueTask DisposeAsync() => writer.DisposeAsync();
}
