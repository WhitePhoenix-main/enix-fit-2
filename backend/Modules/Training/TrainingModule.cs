using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Training;

public static class TrainingModule
{
    public static void AddTrainingModule(this IServiceCollection services)
    {
        services.AddDbContext<TrainingStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", TrainingStore.Schema));
        });
        services.AddScoped<ITrainingEvidence, TrainingEvidence>();
        services.AddScoped<ITrainingHistory, TrainingHistory>();
        services.AddScoped<ICoachWorkouts, CoachPlanWorkouts>();
        services.AddScoped<ITrainingArchive, TrainingArchiveReader>();
        services.AddScoped<ITrainingImports, TrainingImports>();
        services.AddHealthChecks().AddCheck<TrainingReadiness>("training", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateTrainingAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<TrainingStore>().Database.MigrateAsync(token);
    }
}

internal sealed class TrainingReadiness(TrainingStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();

        var probe =
            from session in db.Sessions
            from operation in db.Operations
            from owner in db.OwnerClocks
            from import in db.ImportReceipts
            from source in db.ImportSources
            where false
            select new { session, operation, owner, import, source };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
