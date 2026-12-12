using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Training;

internal static class ImportEndpoints
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false
    };

    internal static void MapImports(this RouteGroupBuilder training)
    {
        var routes = training.MapGroup("/import").ProducesProblem(400).ProducesProblem(413).ProducesProblem(415);
        routes.MapPost("/preview", PreviewAsync).WithName("PreviewImport")
            .Accepts<ImportRequest>("application/json").Produces<ImportReport>();
        routes.MapPost("/commit", CommitAsync).WithName("CommitImport")
            .Accepts<ImportCommit>("application/json").Produces<ImportReport>().ProducesProblem(409);
    }

    private static Task<IResult> PreviewAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ITrainingImports imports, CancellationToken token) =>
        HandleAsync<ImportRequest>(http, expectedActor, imports.PreviewAsync, token);

    private static Task<IResult> CommitAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ITrainingImports imports, CancellationToken token) =>
        HandleAsync<ImportCommit>(http, expectedActor, imports.CommitAsync, token);

    private static async Task<IResult> HandleAsync<T>(HttpContext http, Guid expectedActor,
        Func<Guid, T, CancellationToken, Task<ImportReport>> action, CancellationToken token) where T : class
    {
        var owner = Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        IResult Error(int status, string code) => Results.Problem(statusCode: status,
            extensions: new Dictionary<string, object?> { ["code"] = code, ["traceId"] = http.TraceIdentifier });
        T? body;
        try
        {
            body = await JsonSerializer.DeserializeAsync<T>(http.Request.Body, Input, token);
        }
        catch (JsonException)
        {
            return Error(400, "invalid_request");
        }
        catch (BadHttpRequestException invalid)
        {
            return Error(invalid.StatusCode, invalid.StatusCode == 413 ? "payload_too_large" : "invalid_request");
        }
        if (body == null) return Error(400, "invalid_request");
        try
        {
            return Results.Ok(await action(owner, body, token));
        }
        catch (ImportFault fault)
        {
            return Error(fault.Status, fault.Code);
        }
    }
}
