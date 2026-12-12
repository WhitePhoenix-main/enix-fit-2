using System.Globalization;
using System.Security.Claims;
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

    private static async Task<IResult> ReportAsync(DateOnly from, DateOnly to, DateOnly compareFrom,
        DateOnly compareTo, HttpContext http, [FromServices] ITrainingHistory history, CancellationToken token)
    {
        var input = http.Request.Query;
        if (input.Count != 4 || !ValidDate(input, nameof(from), from) || !ValidDate(input, nameof(to), to) ||
            !ValidDate(input, nameof(compareFrom), compareFrom) || !ValidDate(input, nameof(compareTo), compareTo) ||
            to.DayNumber - from.DayNumber is < 0 or >= 366 ||
            compareTo.DayNumber - compareFrom.DayNumber is < 0 or >= 366)
            return Results.BadRequest();

        var owner = Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var calculator = new AnalyticsCalculator(owner, from, to, compareFrom, compareTo);
        var through = to > compareTo ? to : compareTo;
        await foreach (var session in history.CompletedAsync(owner, through, token))
            calculator.Add(session);
        return Results.Ok(calculator.Finish());
    }

    private static bool ValidDate(IQueryCollection input, string key, DateOnly date) =>
        date.Year is >= 1970 and <= 9998 && input[key].Count == 1 &&
        input[key][0] == date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
