using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Npgsql;

namespace EnixFit.Billing;

public static class BillingModule
{
    public static void AddBillingModule(this IServiceCollection services)
    {
        services.AddDbContext<BillingStore>((provider, options) =>
        {
            var connection = provider.GetRequiredService<IConfiguration>().GetConnectionString("Postgres");
            options.UseNpgsql(connection, pg =>
                pg.MigrationsHistoryTable("__EFMigrationsHistory", BillingStore.Schema));
        });
        services.AddScoped<IEntitlements, BillingAccess>();
        services.AddScoped<BillingData>();
        services.AddHealthChecks().AddCheck<BillingReadiness>("billing", timeout: TimeSpan.FromSeconds(4));
    }

    public static async Task MigrateBillingAsync(this IServiceProvider services, CancellationToken token)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<BillingStore>().Database.MigrateAsync(token);
    }

    internal static bool Local(IHostEnvironment environment, IConfiguration settings)
    {
        if (!environment.IsDevelopment()) return false;
        var connection = settings.GetConnectionString("Postgres");
        if (string.IsNullOrWhiteSpace(connection)) return false;
        var pg = new NpgsqlConnectionStringBuilder(connection);
        if (pg.Host is not ("127.0.0.1" or "::1") || pg.Database is not ("enixfit" or "enixfit_test"))
            return false;
        static bool Loopback(string url) => Uri.TryCreate(url, UriKind.Absolute, out var address) &&
            address.Scheme is "http" or "https" && address.Host is "127.0.0.1" or "[::1]" or "localhost";
        return (settings["Security:BrowserOrigin"] is not { Length: > 0 } origin || Loopback(origin)) &&
            (settings["urls"] ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries).All(Loopback) &&
            string.IsNullOrEmpty(settings["http_ports"]) && string.IsNullOrEmpty(settings["https_ports"]) &&
            !settings.GetSection("Kestrel:Endpoints").Exists();
    }
}

internal sealed class BillingAccess(BillingStore db, TimeProvider clock, IHostEnvironment environment,
    IConfiguration settings) : IEntitlements
{
    public async Task<Entitlements> GetAsync(Guid owner, CancellationToken token)
    {
        if (!BillingModule.Local(environment, settings)) return Entitlements.Free;
        var state = await db.States.AsNoTracking().SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        var now = clock.GetUtcNow();
        if (state is not { Suspended: false, Tier: "pro" or "trainer", ExpiresAt: { } end } ||
            state.IssuedAt > now || end <= now || end - state.IssuedAt != TimeSpan.FromHours(24))
            return Entitlements.Free;
        return new(state.Tier, true, state.Tier == "trainer", end);
    }
}

internal sealed class BillingData(BillingStore db)
{
    internal async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    internal async Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token)
    {
        await JoinAsync(tx, token);
        await db.States.Where(s => s.OwnerId == owner)
            .ExecuteUpdateAsync(set => set.SetProperty(s => s.Suspended, suspended), token);
    }
}

internal sealed class BillingReadiness(BillingStore db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(db.Database.GetConnectionString()) ||
            (await db.Database.GetPendingMigrationsAsync(token)).Any())
            return HealthCheckResult.Unhealthy();
        var probe = from state in db.States from receipt in db.Receipts where false select new { state, receipt };
        await probe.AsNoTracking().ToArrayAsync(token);
        return HealthCheckResult.Healthy();
    }
}
