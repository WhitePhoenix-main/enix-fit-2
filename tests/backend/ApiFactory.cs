using EnixFit.Billing;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace EnixFit.Api.Tests;

internal sealed class ApiFactory(string connection = "", string? environment = null,
    Action<IServiceCollection>? configure = null, bool realBilling = false)
    : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(environment ?? Environments.Production);
        builder.UseSetting("ConnectionStrings:Postgres", connection);
        builder.UseSetting("Security:BrowserOrigin", "https://localhost");
        builder.ConfigureServices(services => services.AddDataProtection().UseEphemeralDataProtectionProvider());
        if (!realBilling) builder.ConfigureServices(services => services.AddSingleton<IEntitlements>(new LegacyAccess()));
        if (configure != null) builder.ConfigureServices(configure);
        builder.UseSetting("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    }

    // Older functional tests exercise all product features independently of tier.
    private sealed class LegacyAccess : IEntitlements
    {
        public Task<Entitlements> GetAsync(Guid owner, CancellationToken token) =>
            Task.FromResult(new Entitlements("trainer", true, true, null));
    }
}
