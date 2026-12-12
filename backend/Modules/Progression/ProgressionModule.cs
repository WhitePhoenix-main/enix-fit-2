using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Progression;

public static class ProgressionModule
{
    public static void AddProgressionModule(this IServiceCollection services)
    {
        services.AddDbContext<ProgressionStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", ProgressionStore.Schema));
        });
        services.AddScoped<EngineEvidence>();
        services.AddScoped<IEngineService, EngineService>();
        services.AddScoped<IPlannerService, PlannerService>();
        services.AddScoped<IWorkoutAdjustments, WorkoutAdjustments>();
        services.AddScoped<IProgressionData, ProgressionData>();
        services.AddHealthChecks().AddCheck<ProgressionReadiness>("progression", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateProgressionAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ProgressionStore>().Database.MigrateAsync(token);
    }
}

internal sealed class ProgressionReadiness(ProgressionStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe =
            from state in db.States
            from card in db.Cards
            from operation in db.Operations
            where false
            select new { state, card, operation };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
