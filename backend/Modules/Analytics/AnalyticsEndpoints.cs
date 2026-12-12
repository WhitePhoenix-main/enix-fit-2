using System.Globalization;
using System.Security.Claims;
using EnixFit.Billing;
using EnixFit.Training;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;

namespace EnixFit.Analytics;

public static class AnalyticsEndpoints
{
    public static void MapAnalyticsEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/v1/analytics", ReportAsync).WithTags("Analytics").WithName("GetAnalytics")
            .RequireAuthorization().RequireRateLimiting("analytics").Produces<AnalyticsReport>()
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
    }

    private static async Task<IResult> ReportAsync(DateOnly from, DateOnly to, DateOnly? compareFrom,
        DateOnly? compareTo, HttpContext http, [FromServices] ITrainingHistory history,
        [FromServices] IEntitlements access, CancellationToken token)
    {
        var input = http.Request.Query;
        if (!ValidDate(input, nameof(from), from) || !ValidDate(input, nameof(to), to) ||
            to.DayNumber - from.DayNumber is < 0 or >= 366)
            return Results.BadRequest();

        var owner = Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var through = to;
        if (input.Count != 2)
        {
            if (input.Count != 4 || compareFrom is not { } start || compareTo is not { } end ||
                !ValidDate(input, nameof(compareFrom), start) || !ValidDate(input, nameof(compareTo), end) ||
                end.DayNumber - start.DayNumber is < 0 or >= 366)
                return Results.BadRequest();
            if (!(await access.GetAsync(owner, token)).Pro)
                return Results.Problem(statusCode: 403, extensions: new Dictionary<string, object?>
                {
                    ["code"] = "feature_required",
                    ["traceId"] = http.TraceIdentifier
                });
            if (end > through) through = end;
        }
        var calculator = new AnalyticsCalculator(owner, from, to, compareFrom, compareTo);
        await foreach (var session in history.CompletedAsync(owner, through, token))
            calculator.Add(session);
        return Results.Ok(calculator.Finish());
    }

    private static bool ValidDate(IQueryCollection input, string key, DateOnly date) =>
        date.Year is >= 1970 and <= 9998 && input[key].Count == 1 &&
        input[key][0] == date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
