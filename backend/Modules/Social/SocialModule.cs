using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Social;

public static class SocialModule
{
    public static void AddSocialModule(this IServiceCollection services)
    {
        services.AddDbContext<SocialStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", SocialStore.Schema));
        });
        services.AddSharing();
        services.AddScoped<ISocialService, SocialService>();
        services.AddScoped<ISocialData, SocialData>();
        services.AddHealthChecks().AddCheck<SocialReadiness>("social", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateSocialAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<SocialStore>().Database.MigrateAsync(token);
    }
}

internal sealed class SocialReadiness(SocialStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe =
            from state in db.States
            from invite in db.Invites
            from contact in db.Contacts
            from grant in db.Grants
            from operation in db.Operations
            where false
            select new { state, invite, contact, grant, operation };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
