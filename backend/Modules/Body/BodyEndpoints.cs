using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Body;

public static class BodyEndpoints
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false,
        Converters = { new ExactMeasurement() }
    };

    // Decimal parsing can silently round a very precise JSON number or underflow
    // to zero. Compare numeric values, allowing equivalent exponent spellings.
    private sealed class ExactMeasurement : JsonConverter<decimal>
    {
        public override decimal Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType != JsonTokenType.Number || !reader.TryGetDecimal(out var value))
                throw new JsonException();
            try
            {
                if (!JsonElement.DeepEquals(JsonElement.ParseValue(ref reader), JsonSerializer.SerializeToElement(value)))
                    throw new JsonException();
                return value;
            }
            catch (ArgumentOutOfRangeException invalidExponent)
            {
                // DeepEquals rejects exponents outside its integer range.
                throw new JsonException("Invalid measurement exponent.", invalidExponent);
            }
        }

        public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options) =>
            writer.WriteNumberValue(value);
    }

    internal static ValueTask<BodyCommand?> ReadCommandAsync(Stream body, CancellationToken token) =>
        JsonSerializer.DeserializeAsync<BodyCommand>(body, Input, token);

    public static void MapBodyEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/body").WithTags("Body")
            .RequireAuthorization().RequireRateLimiting("body")
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("", BookAsync).WithName("GetBody").Produces<BodyBook>();
        group.MapPost("/operations", ChangeAsync).WithName("ChangeBody").Accepts<BodyCommand>("application/json")
            .Produces<BodyBook>().ProducesProblem(404).ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
        endpoints.MapPhotoEndpoints();
    }

    private static async Task<IResult> BookAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] BodyService service, CancellationToken token)
    {
        var owner = BodyService.OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        return Results.Ok(await service.ReadAsync(owner, token));
    }

    private static async Task<IResult> ChangeAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] BodyService service, CancellationToken token)
    {
        if (BodyService.OwnerId(http) != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        BodyCommand? command;
        try
        {
            command = await ReadCommandAsync(http.Request.Body, token);
        }
        catch (JsonException)
        {
            return Results.BadRequest();
        }
        catch (BadHttpRequestException invalid)
        {
            return Results.StatusCode(invalid.StatusCode);
        }
        if (command == null || !BodyRules.ValidCommand(command)) return Results.BadRequest();
        return await service.ApplyAsync(http, expectedActor, command.OperationId, command.BaseRevision, command,
            (owner, db, ct) => BodyMeasurements.ApplyAsync(owner, db, command, ct), token);
    }
}
