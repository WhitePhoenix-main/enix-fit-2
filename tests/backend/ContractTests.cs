using System.Net;
using System.Text.Json;
using EnixFit.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed class ContractTests
{
    [Theory]
    [InlineData("live", HttpStatusCode.OK, "healthy")]
    [InlineData("ready", HttpStatusCode.ServiceUnavailable, "unhealthy")]
    public async Task MissingDatabaseDoesNotHideLiveness(string probe, HttpStatusCode code, string status)
    {
        await using var app = new ApiFactory();
        using var client = app.CreateClient();
        var token = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync($"/api/health/{probe}", token);

        Assert.Equal(code, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        Assert.Equal($"{{\"status\":\"{status}\"}}", await response.Content.ReadAsStringAsync(token));
    }

    [Fact]
    public async Task DatabaseErrorsDoNotReachClients()
    {
        await using var app = new ApiFactory("Host=127.0.0.1;Port=1;Database=unavailable;Timeout=1");
        using var client = app.CreateClient();
        var token = TestContext.Current.CancellationToken;
        using var response = await client.GetAsync("/api/health/ready", token);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("""{"status":"unhealthy"}""", await response.Content.ReadAsStringAsync(token));
    }

    [Fact]
    public async Task OpenApiIsNotPublicInProduction()
    {
        await using var app = new ApiFactory();
        using var client = app.CreateClient();
        using var response = await client.GetAsync("/openapi/v1.json", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task DevelopmentContractDescribesReadinessFailures()
    {
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = app.CreateClient();
        using var document = JsonDocument.Parse(
            await client.GetStringAsync("/openapi/v1.json", TestContext.Current.CancellationToken));
        var paths = document.RootElement.GetProperty("paths");
        var ready = paths.GetProperty("/api/health/ready").GetProperty("get");
        Assert.Equal("GetReadiness", ready.GetProperty("operationId").GetString());
        Assert.True(ready.GetProperty("responses").TryGetProperty("503", out _));
        Assert.True(ready.GetProperty("responses").TryGetProperty("200", out _));
        Assert.True(paths.GetProperty("/api/health/live").TryGetProperty("get", out _));
    }

    [Fact]
    public async Task IdentityModelHasMigrationAndNoUntrackedChanges()
    {
        await using var app = new ApiFactory();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        Assert.NotEmpty(db.Database.GetMigrations());
        Assert.False(db.Database.HasPendingModelChanges());
    }
}
