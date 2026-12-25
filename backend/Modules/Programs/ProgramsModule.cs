using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Programs;

public static class ProgramsModule
{
    public static void AddProgramsModule(this IServiceCollection services)
    {
        services.AddDbContext<ProgramStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", ProgramStore.Schema));
        });
        services.AddScoped<IProgramService, ProgramService>();
        services.AddScoped<IPlanRuns, PlanRuns>();
        services.AddScoped<IPlanPreview, PlanPreview>();
        services.AddScoped<IPlanBaselines, PlanBaselines>();
        services.AddScoped<ISharingPrograms, SharingPrograms>();
        services.AddScoped<ICoachPlans, CoachPlans>();
        services.AddScoped<IProgramsData, ProgramsData>();
        services.AddHealthChecks().AddCheck<ProgramsReadiness>("programs", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateProgramsAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<ProgramStore>().Database.MigrateAsync(token);
    }
}

internal sealed class ProgramsReadiness(ProgramStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe =
            from program in db.Programs
            from version in db.Versions
            from cycle in db.Cycles
            from operation in db.Operations
            from primary in db.PrimaryPrograms
            where false
            select new { program, version, cycle, operation, primary };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
