using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace EnixFit.Identity;

public static class IdentityModule
{
    public static void AddIdentityModule(this IServiceCollection services)
    {
        services.AddDbContext<IdentityStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", IdentityStore.Schema));
        });

        services.AddIdentityCore<ApplicationUser>(options =>
        {
            options.User.RequireUniqueEmail = true;
            options.Stores.SchemaVersion = IdentitySchemaVersions.Version3;
        })
        .AddRoles<IdentityRole<Guid>>()
        .AddEntityFrameworkStores<IdentityStore>();

        services.AddHealthChecks().AddCheck<IdentityReadiness>("identity", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateIdentityAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()))
        {
            throw new InvalidOperationException("Set ConnectionStrings__Postgres before running migrations.");
        }

        await db.Database.MigrateAsync(token);
    }
}

internal sealed class IdentityReadiness(IdentityStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(cancellationToken)).Any())
        {
            return HealthCheckResult.Unhealthy();
        }

        // Verify read permissions and table availability without reading any user data.
        await db.Users.Where(_ => false).Select(user => user.Id).ToArrayAsync(cancellationToken);
        return HealthCheckResult.Healthy();
    }
}
