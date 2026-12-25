using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Coaching;

public static class CoachingEndpoints
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false
    };

    public static void MapCoachingEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/coaching").WithTags("Coaching").RequireAuthorization()
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("", BookAsync).WithName("GetCoaching").RequireRateLimiting("coaching").Produces<CoachBook>();
        group.MapGet("/links/{id:guid}", RoomAsync).WithName("GetCoachRoom").RequireRateLimiting("coaching")
            .Produces<CoachRoom>().ProducesProblem(404);
        group.MapGet("/links/{id:guid}/workouts/{workoutId:guid}/sets", SetsAsync)
            .WithName("GetCoachSetDetails").RequireRateLimiting("coaching")
            .Produces<CoachSetDetails>().ProducesProblem(404);
        group.MapPost("/operations", ChangeAsync).WithName("ChangeCoaching").RequireRateLimiting("coaching-write")
            .Accepts<CoachCommand>("application/json").Produces<CoachBook>().ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
    }

    private static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> BookAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ICoachingService coaching, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        return Results.Ok(await coaching.ReadAsync(owner, token));
    }

    private static async Task<IResult> RoomAsync(Guid id, [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ICoachingService coaching, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        try
        {
            var room = await coaching.RoomAsync(owner, id, token);
            return room == null ? Results.NotFound() : Results.Ok(room);
        }
        catch (CoachingFault fault) when (fault.Status == 403)
        {
            return Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
            {
                ["code"] = fault.Code,
                ["traceId"] = http.TraceIdentifier
            });
        }
        catch (CoachingFault fault) when (fault.Status is 404 or 409)
        {
            // Prevent access to a room containing an unavailable assignment.
            return Results.NotFound();
        }
    }

    private static async Task<IResult> SetsAsync(Guid id, Guid workoutId, [FromQuery] int revision,
        [FromQuery] int accessRevision, [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ICoachingService coaching, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        var details = await coaching.SetsAsync(owner, id, workoutId, revision, accessRevision, token);
        return details == null ? Results.NotFound() : Results.Ok(details);
    }

    private static async Task<IResult> ChangeAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ICoachingService coaching, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        CoachCommand? command;
        try
        {
            command = await JsonSerializer.DeserializeAsync<CoachCommand>(http.Request.Body, Input, token);
        }
        catch (JsonException)
        {
            return Results.BadRequest();
        }
        catch (BadHttpRequestException invalid)
        {
            return Results.StatusCode(invalid.StatusCode);
        }
        if (command == null) return Results.BadRequest();
        try
        {
            var result = await coaching.ApplyAsync(owner, command, token);
            http.Response.Headers["X-Operation-Id"] = command.OperationId.ToString();
            http.Response.Headers["X-Applied-Revision"] = result.Revision.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(result.Book);
        }
        catch (CoachingFault fault)
        {
            return Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
            {
                ["code"] = fault.Code,
                ["traceId"] = http.TraceIdentifier
            });
        }
    }
}

internal interface ICoachingService
{
    Task<CoachBook> ReadAsync(Guid owner, CancellationToken token);
    Task<CoachSetDetails?> SetsAsync(Guid owner, Guid id, Guid workoutId, int revision, int accessRevision,
        CancellationToken token);
    Task<CoachRoom?> RoomAsync(Guid owner, Guid id, CancellationToken token);
    Task<(CoachBook Book, int Revision)> ApplyAsync(Guid owner, CoachCommand command, CancellationToken token);
}
