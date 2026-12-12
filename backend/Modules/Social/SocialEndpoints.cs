using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Social;

public static class SocialEndpoints
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false
    };

    public static void MapSocialEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/social").WithTags("Social").RequireAuthorization()
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("", BookAsync).WithName("GetSocial").RequireRateLimiting("social").Produces<SocialBook>();
        group.MapGet("/shares/{id:guid}", ShareAsync).WithName("GetShare").RequireRateLimiting("social")
            .Produces<SharePreview>().ProducesProblem(404);
        group.MapPost("/operations", ChangeAsync).WithName("ChangeSocial").RequireRateLimiting("social-write")
            .Accepts<SocialCommand>("application/json").Produces<SocialBook>().ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
    }

    private static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> BookAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ISocialService social, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        return Results.Ok(await social.ReadAsync(owner, token));
    }

    private static async Task<IResult> ShareAsync(Guid id, [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ISocialService social, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        try
        {
            var preview = await social.PreviewAsync(owner, id, token);
            return preview == null ? Results.NotFound() : Results.Ok(preview);
        }
        catch (SocialFault fault) when (fault.Status is 404 or 409)
        {
            // A snapshot that no longer passes program validation is inaccessible.
            return Results.NotFound();
        }
    }

    private static async Task<IResult> ChangeAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] ISocialService social, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        SocialCommand? command;
        try
        {
            command = await JsonSerializer.DeserializeAsync<SocialCommand>(http.Request.Body, Input, token);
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
            var result = await social.ApplyAsync(owner, command, token);
            http.Response.Headers["X-Operation-Id"] = command.OperationId.ToString();
            http.Response.Headers["X-Applied-Revision"] = result.Revision.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(result.Book);
        }
        catch (SocialFault fault)
        {
            return Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
            {
                ["code"] = fault.Code,
                ["traceId"] = http.TraceIdentifier
            });
        }
    }
}

internal interface ISocialService
{
    Task<SocialBook> ReadAsync(Guid owner, CancellationToken token);
    Task<SharePreview?> PreviewAsync(Guid owner, Guid id, CancellationToken token);
    Task<(SocialBook Book, int Revision)> ApplyAsync(Guid owner, SocialCommand command, CancellationToken token);
}
