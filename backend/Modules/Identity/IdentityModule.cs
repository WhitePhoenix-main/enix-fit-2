using EnixFit.Billing;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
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
            options.Password.RequiredLength = 15;
            options.Password.RequireDigit = false;
            options.Password.RequireNonAlphanumeric = false;
            options.Password.RequireLowercase = false;
            options.Password.RequireUppercase = false;
        })
        .AddRoles<IdentityRole<Guid>>()
        .AddEntityFrameworkStores<IdentityStore>();

        services.Configure<PasswordHasherOptions>(options => options.IterationCount = 220_000);
        services.AddScoped<BrowserSessions>();
        services.AddScoped<ISimulationAccounts, SimulationAccounts>();
        services.AddSingleton<ExportGate>();
        services.AddScoped<IAccountService, AccountService>();
        services.AddScoped<AccountPurge>();
        services.AddScoped<ISocialProfiles, SocialProfiles>();
        services.AddScoped<IViewerZone, SocialProfiles>();
        services.AddSingleton<CredentialThrottle>();
        services.AddSingleton<IAntiforgeryAdditionalDataProvider, SessionAntiforgeryData>();
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
        {
            options.Cookie.Name = "__Host-enix";
            options.Cookie.HttpOnly = true;
            options.Cookie.Path = "/";
            options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.SlidingExpiration = true;
            options.ExpireTimeSpan = TimeSpan.FromHours(8);
            options.Events.OnValidatePrincipal = context => context.HttpContext.RequestServices
                .GetRequiredService<BrowserSessions>().ValidateAsync(context);
            options.Events.OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            };
            options.Events.OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return Task.CompletedTask;
            };
        });
        services.AddAuthorization();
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

internal sealed class SessionAntiforgeryData : IAntiforgeryAdditionalDataProvider
{
    public string GetAdditionalData(HttpContext context) =>
        context.User.FindFirst(BrowserSessions.SessionId)?.Value ?? "anonymous";

    public bool ValidateAdditionalData(HttpContext context, string additionalData) =>
        additionalData == GetAdditionalData(context);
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
        await db.Users.Where(_ => false).Select(user => new { user.Id, user.DeleteAt }).ToArrayAsync(cancellationToken);
        await db.Sessions.AsNoTracking().Where(_ => false).ToArrayAsync(cancellationToken);
        return HealthCheckResult.Healthy();
    }
}
