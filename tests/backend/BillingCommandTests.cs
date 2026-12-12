using System.Diagnostics;
using EnixFit.Billing;
using EnixFit.Identity;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Theory]
    [InlineData("127.0.0.1", "enixfit_test", "Development", "http://127.0.0.1:5080", true)]
    [InlineData("127.0.0.1", "enixfit_test", "Production", "", false)]
    [InlineData("127.0.0.1", "enixfit_test", "Staging", "", false)]
    [InlineData("127.0.0.1", "other", "Development", "", false)]
    [InlineData("127.0.0.1", "enixfit_test", "Development", "http://*:5080", false)]
    [InlineData("127.0.0.1", "enixfit_test", "Development", "http://localhost:5080;https://host.invalid", false)]
    [InlineData("127.0.0.1,host.invalid", "enixfit_test", "Development", "", false)]
    [InlineData("host.invalid", "enixfit_test", "Development", "", false)]
    [InlineData("/tmp", "enixfit_test", "Development", "", false)]
    public async Task BillingSimulationIsLocalOnlyAndHasNoHttpRoute(string host, string database, string environment,
        string urls, bool allowed)
    {
        await using var app = new ApiFactory(environment: environment, realBilling: true);
        var env = app.Services.GetRequiredService<IHostEnvironment>();
        var settings = new ConfigurationManager();
        settings["ConnectionStrings:Postgres"] = new NpgsqlConnectionStringBuilder
        {
            Host = host,
            Database = database
        }.ConnectionString;
        settings["urls"] = urls;
        Assert.Equal(allowed, BillingModule.Local(env, settings));
        settings["Security:BrowserOrigin"] = "https://host.invalid";
        Assert.False(BillingModule.Local(env, settings));
        var routes = app.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();
        Assert.DoesNotContain(routes, r => r.RoutePattern.RawText?.Contains("billing", StringComparison.OrdinalIgnoreCase) == true ||
            r.RoutePattern.RawText?.Contains("simulate", StringComparison.OrdinalIgnoreCase) == true);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L02_CliRefusesNonDevelopmentAndWrongAccountsWithoutGrantingOrStartingHttp() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var connection = Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES")!;
            var pg = new NpgsqlConnectionStringBuilder(connection);
            Assert.Equal("enixfit_test", pg.Database);
            Assert.Equal("127.0.0.1", pg.Host);
            async Task<int> Invoke(string environment, Guid owner, string tier, params string[] extras)
            {
                var start = new ProcessStartInfo("dotnet")
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardError = true,
                    RedirectStandardOutput = true,
                    WorkingDirectory = AppContext.BaseDirectory
                };
                start.Environment.Clear();
                foreach (var name in new[] { "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
                    "SystemRoot", "TEMP", "TMP", "DOTNET_ROOT" })
                    if (Environment.GetEnvironmentVariable(name) is { } value) start.Environment[name] = value;
                start.Environment["ConnectionStrings__Postgres"] = connection;
                start.Environment["ASPNETCORE_ENVIRONMENT"] = environment is "profile" or "ambiguous"
                    ? Environments.Development : environment;
                if (environment == "profile") start.Environment["DOTNET_LAUNCH_PROFILE"] = "http";
                else start.Environment["DOTNET_ENVIRONMENT"] = environment == "ambiguous" ? Environments.Production : environment;
                start.ArgumentList.Add(typeof(Program).Assembly.Location);
                start.ArgumentList.Add("--simulate-tier");
                start.ArgumentList.Add(owner.ToString("D"));
                start.ArgumentList.Add(tier);
                foreach (var extra in extras) start.ArgumentList.Add(extra);
                using var process = Process.Start(start)!;
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(30));
                try
                {
                    var errors = process.StandardError.ReadToEndAsync(timeout.Token);
                    var output = process.StandardOutput.ReadToEndAsync(timeout.Token);
                    await process.WaitForExitAsync(timeout.Token);
                    var text = await errors + await output;
                    Assert.False(text.Contains(owner.ToString(), StringComparison.OrdinalIgnoreCase));
                    Assert.False(text.Contains(connection, StringComparison.Ordinal));
                    return process.ExitCode;
                }
                finally
                {
                    if (!process.HasExited) process.Kill();
                }
            }

            var owner = f.Owner.Id;
            Assert.Equal(1, await Invoke(Environments.Production, owner, "pro"));
            Assert.Equal(1, await Invoke("profile", owner, "pro"));
            Assert.Equal(1, await Invoke("ambiguous", owner, "pro"));
            Assert.Equal(1, await Invoke(Environments.Staging, owner, "trainer", "--environment", "Development"));
            Assert.Equal(1, await Invoke(Environments.Development, owner, "trainer", "--migrate"));
            Assert.Equal(1, await Invoke(Environments.Development, Guid.NewGuid(), "trainer"));
            Assert.Equal(1, await Invoke(Environments.Development, owner, "admin"));
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Owner, ct));
            Assert.Equal(0, await Invoke(Environments.Development, owner, "trainer"));
            Assert.True((await CurrentTierAsync(f.Owner, ct)).Trainer);
            await using var outside = new ApiFactory(connection, Environments.Production, realBilling: true);
            await using var scope = outside.Services.CreateAsyncScope();
            Assert.Equal(Entitlements.Free,
                await scope.ServiceProvider.GetRequiredService<IEntitlements>().GetAsync(owner, ct));
            using var simulator = new TierSimulator(outside.Services);
            Assert.Equal(Delivery.Refused, await simulator.ChangeAsync(owner, "free", ct));
            Assert.True((await CurrentTierAsync(f.Owner, ct)).Trainer);
            var identity = scope.ServiceProvider.GetRequiredService<IdentityStore>();
            // Change only the domain of the second, disposable test account. No real email is used.
            await identity.Users.Where(u => u.Id == f.Peer.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(u => u.Email, "synthetic@other.invalid"), ct);
            Assert.Equal(1, await Invoke(Environments.Development, f.Peer.Id, "trainer"));
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Peer, ct));
        }, realBilling: true);
}
