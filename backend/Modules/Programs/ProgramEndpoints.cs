using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Programs;

public static class ProgramEndpoints
{
    public static void MapProgramEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/programs").WithTags("Programs")
            .RequireAuthorization().RequireRateLimiting("programs")
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("", BookAsync).WithName("GetPrograms").Produces<ProgramBook>();
        group.MapPost("/operations", ApplyAsync).WithName("ApplyProgramOperation")
            .Produces<ProgramView>().ProducesProblem(400).ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413);
    }

    private static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> BookAsync(HttpContext http, [FromServices] IProgramService programs,
        CancellationToken token) => Results.Ok(await programs.ReadAsync(OwnerId(http), token));

    private static async Task<IResult> ApplyAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        ProgramCommand command, HttpContext http, [FromServices] IProgramService programs, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        try
        {
            var result = await programs.ApplyAsync(owner, command, token);
            http.Response.Headers["X-Operation-Id"] = command.OperationId.ToString();
            http.Response.Headers["X-Applied-Revision"] = result.Revision.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(result.View);
        }
        catch (ProgramFault fault)
        {
            return Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
            {
                ["code"] = fault.Code,
                ["traceId"] = http.TraceIdentifier
            });
        }
    }
}

internal interface IProgramService
{
    Task<ProgramBook> ReadAsync(Guid owner, CancellationToken token);
    Task<(ProgramView View, int Revision)> ApplyAsync(Guid owner, ProgramCommand command, CancellationToken token);
}

public sealed class ProgramFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
