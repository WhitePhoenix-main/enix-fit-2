using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Coaching;

public static class CoachingModule
{
    public static void AddCoachingModule(this IServiceCollection services)
    {
        services.AddDbContext<CoachingStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", CoachingStore.Schema));
        });
        services.AddScoped<ICoachingService, CoachingService>();
        services.AddScoped<IAssignedVersions, AssignedVersions>();
        services.AddScoped<ICoachingData, CoachingData>();
        services.AddHealthChecks().AddCheck<CoachingReadiness>("coaching", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateCoachingAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<CoachingStore>().Database.MigrateAsync(token);
    }
}

internal sealed class CoachingReadiness(CoachingStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe =
            from state in db.States
            from invite in db.Invites
            from link in db.Links
            from assignment in db.Assignments
            from proposal in db.Proposals
            from message in db.Messages
            from notice in db.Notices
            from operation in db.Operations
            where false
            select new { state, invite, link, assignment, proposal, message, notice, operation };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
