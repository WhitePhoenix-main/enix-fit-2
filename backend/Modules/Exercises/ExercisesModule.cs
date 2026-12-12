using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Exercises;

public static class ExercisesModule
{
    public static void AddExercisesModule(this IServiceCollection services)
    {
        services.AddSingleton(EditorialCatalog.Load());
        services.AddScoped<IExerciseLookup, ExerciseLookup>();
        services.AddScoped<IPlanningCatalog, PlanningCatalog>();
        services.AddScoped<IGymEvidence, GymEvidence>();
        services.AddDbContext<ExerciseStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", ExerciseStore.Schema));
        });
        services.AddScoped<IExercisesData, ExercisesData>();
        services.AddHealthChecks().AddCheck<ExerciseReadiness>("exercises", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateExercisesAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ExerciseStore>();
        await db.Database.MigrateAsync(token);
    }
}

internal sealed class ExerciseReadiness(ExerciseStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(cancellationToken)).Any())
            return HealthCheckResult.Unhealthy();

        // PostgreSQL resolves every mapped column and checks SELECT permissions before
        // optimizing the constant false predicate. No account data is returned.
        var probe =
            from exercise in db.CustomExercises
            from note in db.Notes
            from gym in db.Gyms
            from item in db.GymItems
            where false
            select new { exercise, note, gym, item };
        await probe.AsNoTracking().ToArrayAsync(cancellationToken);
        return HealthCheckResult.Healthy();
    }
}
