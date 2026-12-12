using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Body;

public static class BodyModule
{
    public static void AddBodyModule(this IServiceCollection services)
    {
        services.AddDbContext<BodyStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", BodyStore.Schema));
        });
        services.AddScoped<BodyService>();
        services.AddPhotoModule();
        services.AddScoped<IBodyData, BodyData>();
        services.AddHealthChecks().AddCheck<BodyReadiness>("body", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateBodyAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<BodyStore>().Database.MigrateAsync(token);
    }
}

internal sealed class BodyReadiness(BodyStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe =
            from state in db.States
            from metric in db.Metrics
            from entry in db.Entries
            from goal in db.Goals
            from photo in db.Photos
            from cleanup in db.PhotoDeletes
            from operation in db.Operations
            where false
            select new { state, metric, entry, goal, photo, cleanup, operation };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
