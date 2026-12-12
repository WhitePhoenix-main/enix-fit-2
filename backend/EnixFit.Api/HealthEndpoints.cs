using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Api;

internal sealed record HealthResponse(string Status);

internal static class HealthEndpoints
{
    public static void MapHealthEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var health = endpoints.MapGroup("/api/health").WithTags("Health");
        health.AddEndpointFilter((context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "no-store";
            return next(context);
        });

        health.MapGet("/live", () => TypedResults.Ok(new HealthResponse("healthy")))
            .WithName("GetLiveness")
            .WithSummary("Check that the API process is responsive.");

        health.MapGet("/ready", async (HealthCheckService checks, CancellationToken token) =>
        {
            var report = await checks.CheckHealthAsync(token);
            return report.Status == HealthStatus.Healthy
                ? Results.Ok(new HealthResponse("healthy"))
                : Results.Json(new HealthResponse("unhealthy"), statusCode: StatusCodes.Status503ServiceUnavailable);
        })
        .WithName("GetReadiness")
        .RequireRateLimiting("readiness")
        .WithSummary("Check PostgreSQL connectivity and applied migrations.")
        .Produces<HealthResponse>()
        .ProducesProblem(StatusCodes.Status429TooManyRequests)
        .Produces<HealthResponse>(StatusCodes.Status503ServiceUnavailable);
    }
}
