using System.Net;
using EnixFit.Exercises;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("history")]
    [InlineData("custom")]
    [InlineData("notes")]
    [InlineData("gyms")]
    [InlineData("items")]
    [InlineData("restricted")]
    public async Task ReadinessFailsClosedWhenExerciseStorageIsUnavailable(string condition)
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token);
        await using var scope = app.Services.CreateAsyncScope();
        var store = scope.ServiceProvider.GetRequiredService<ExerciseStore>();

        // The probe and the simulated fault share one connection. No schema or role
        // changes are committed, including when a request fails or the test is cancelled.
        await using var probe = app.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<ExerciseStore>();
            services.AddSingleton(store);
        }));
        using var client = probe.CreateClient();
        const string ready = "/api/health/ready";
        const string healthy = """{"status":"healthy"}""";
        Assert.Equal(healthy, await client.GetStringAsync(ready, token));
        await using (var transaction = await store.Database.BeginTransactionAsync(token))
        {
            await store.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '2s'", token);
            if (condition == "restricted")
            {
                var canSwitch = await store.Database
                    .SqlQueryRaw<bool>("""SELECT pg_has_role(current_user, 'pg_read_all_stats', 'SET') AS "Value" """)
                    .SingleAsync(token);
                Assert.SkipWhen(!canSwitch, "The test role cannot switch to pg_read_all_stats.");
            }
            var statement = condition switch
            {
                "history" => """ALTER TABLE exercises."__EFMigrationsHistory" RENAME TO missing_history""",
                "custom" => """ALTER TABLE exercises."CustomExercises" RENAME TO missing_custom""",
                "notes" => """ALTER TABLE exercises."Notes" RENAME TO missing_notes""",
                "gyms" => """ALTER TABLE exercises."Gyms" RENAME TO missing_gyms""",
                "items" => """ALTER TABLE exercises."GymItems" RENAME TO missing_items""",
                "restricted" => "SET LOCAL ROLE pg_read_all_stats",
                _ => throw new ArgumentOutOfRangeException(nameof(condition))
            };
            await store.Database.ExecuteSqlRawAsync(statement, token);

            using var unavailable = await client.GetAsync(ready, token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
            Assert.True(unavailable.Headers.CacheControl?.NoStore);
            Assert.Equal("""{"status":"unhealthy"}""", await unavailable.Content.ReadAsStringAsync(token));
            Assert.Equal(healthy, await client.GetStringAsync("/api/health/live", token));
            await transaction.RollbackAsync(token);
        }
        Assert.Equal(healthy, await client.GetStringAsync(ready, token));
    }
}
