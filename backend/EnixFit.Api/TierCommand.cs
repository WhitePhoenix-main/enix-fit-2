using EnixFit.Billing;

namespace EnixFit.Api;

internal static class TierCommand
{
    internal static async Task<int> RunAsync(IServiceProvider services, string[] args, CancellationToken token)
    {
        try
        {
            if (args is ["--simulate-tier", var id, "free" or "pro" or "trainer"] &&
                Guid.TryParseExact(id, "D", out var owner) &&
                services.GetRequiredService<IHostEnvironment>().IsDevelopment() && ExplicitDevelopment())
            {
                using var simulator = new TierSimulator(services);
                if (await simulator.ChangeAsync(owner, args[2], token) == Delivery.Applied) return 0;
            }
        }
        catch (Exception)
        {
            // CLI diagnostics must not echo the connection string or any account details.
        }
        Console.Error.WriteLine("Tier simulation refused. Requires local Development and a synthetic account.");
        return 1;
    }

    private static bool ExplicitDevelopment()
    {
        static bool Development(string? value) =>
            string.Equals(value, Environments.Development, StringComparison.OrdinalIgnoreCase);
        var host = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT");
        var web = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");
        // The default launch profile itself sets ASPNETCORE_ENVIRONMENT. Require a second,
        // explicit opt-in rather than treating that implicit default as operator consent.
        if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DOTNET_LAUNCH_PROFILE")) && !Development(host))
            return false;
        return (Development(host) || Development(web)) && (string.IsNullOrEmpty(host) || Development(host)) &&
            (string.IsNullOrEmpty(web) || Development(web));
    }
}
