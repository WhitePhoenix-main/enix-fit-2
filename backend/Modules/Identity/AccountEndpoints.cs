using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Identity;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class DeletionRequest
{
    public required string Password { get; init; }
    public required bool Confirm { get; init; }
}

public sealed record DeletionStatus(DateTimeOffset DeleteAt);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ExportRequest
{
    public required string Password { get; init; }
}

public static class AccountEndpoints
{
    public static void MapAccountEndpoints(this IEndpointRouteBuilder endpoints, bool allowDeletion)
    {
        var group = endpoints.MapGroup("/api/v1/account").WithTags("Identity").RequireAuthorization()
            .RequireRateLimiting("credentials").ProducesProblem(400).ProducesProblem(401)
            .ProducesProblem(403).ProducesProblem(429);
        group.MapPost("/export", ExportAsync).WithName("ExportAccount")
            .Produces(200, typeof(Stream), "application/zip").ProducesProblem(413).ProducesProblem(503);
        if (!allowDeletion) return;
        group.MapPost("/deletion", DeleteAsync).WithName("ScheduleDeletion").Produces<DeletionStatus>();
        endpoints.MapPost("/api/v1/auth/cancel-deletion", CancelAsync).WithTags("Identity")
            .WithName("CancelDeletion").AllowAnonymous().RequireRateLimiting("credentials")
            .Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403)
            .ProducesProblem(409).ProducesProblem(429);
    }

    private static Task<IResult> ExportAsync(ExportRequest input,
        [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] IAccountService account) => account.ExportAsync(http, expectedActor, input);

    private static Task<IResult> DeleteAsync(DeletionRequest input,
        [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] IAccountService account) => account.DeleteAsync(http, expectedActor, input);

    private static Task<IResult> CancelAsync(Credentials input, HttpContext http,
        [FromServices] IAccountService account) => account.CancelAsync(http, input);
}

internal interface IAccountService
{
    Task<IResult> ExportAsync(HttpContext http, Guid expectedActor, ExportRequest input);
    Task<IResult> DeleteAsync(HttpContext http, Guid expectedActor, DeletionRequest input);
    Task<IResult> CancelAsync(HttpContext http, Credentials input);
}
