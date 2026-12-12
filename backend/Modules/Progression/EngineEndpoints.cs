using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Progression;

public static class EngineEndpoints
{
    private static readonly JsonSerializerOptions PlannerJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false
    };

    public static void MapEngineEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/engine").WithTags("Progression")
            .RequireAuthorization().RequireRateLimiting("engine")
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("", BookAsync).WithName("GetEngine").Produces<EngineBook>();
        group.MapPost("/operations", ApplyAsync).WithName("ApplyEngineOperation")
            .Produces<EngineBook>().ProducesProblem(400).ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413);
        group.MapPost("/preview", PreviewAsync).WithName("PreviewPlan").Accepts<PlannerRequest>("application/json")
            .Produces<PlannerPreview>().ProducesProblem(400).ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
    }

    private static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> BookAsync(HttpContext http, [FromServices] IEngineService engine,
        CancellationToken token) => Results.Ok(await engine.ReadAsync(OwnerId(http), token));

    private static async Task<IResult> PreviewAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] IPlannerService planner, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        PlannerRequest? request;
        try
        {
            // Exact camelCase names, strict numbers and no repeated JSON keys.
            request = await JsonSerializer.DeserializeAsync<PlannerRequest>(http.Request.Body, PlannerJson, token);
        }
        catch (JsonException)
        {
            return Results.BadRequest();
        }
        catch (BadHttpRequestException invalid)
        {
            return Results.StatusCode(invalid.StatusCode);
        }
        if (request == null) return Results.BadRequest();
        try
        {
            return Results.Ok(await planner.PreviewAsync(owner, request, token));
        }
        catch (EngineFault fault)
        {
            return Problem(http, fault);
        }
    }

    private static async Task<IResult> ApplyAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        EngineCommand command, HttpContext http, [FromServices] IEngineService engine, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        try
        {
            var result = await engine.ApplyAsync(owner, command, token);
            http.Response.Headers["X-Operation-Id"] = command.OperationId.ToString();
            http.Response.Headers["X-Applied-Revision"] = result.Revision.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(result.Book);
        }
        catch (EngineFault fault)
        {
            return Problem(http, fault);
        }
    }

    private static IResult Problem(HttpContext http, EngineFault fault) =>
        Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
        {
            ["code"] = fault.Code,
            ["traceId"] = http.TraceIdentifier
        });
}

internal interface IPlannerService
{
    Task<PlannerPreview> PreviewAsync(Guid owner, PlannerRequest request, CancellationToken token);
}

internal interface IEngineService
{
    Task<EngineBook> ReadAsync(Guid owner, CancellationToken token);
    Task<(EngineBook Book, int Revision)> ApplyAsync(Guid owner, EngineCommand command, CancellationToken token);
}

internal sealed class EngineFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
