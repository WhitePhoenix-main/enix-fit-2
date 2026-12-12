using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task<ApiFactory> MigratedAppAsync(CancellationToken token,
        Action<IServiceCollection>? configure = null, string? environment = null, bool realBilling = false)
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES"));
        Assert.EndsWith("_test", connection.Database, StringComparison.Ordinal);
        var app = new ApiFactory(connection.ConnectionString, environment, configure, realBilling);
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        Assert.Equal(connection.Database, db.Database.GetDbConnection().Database);
        await app.Services.MigrateIdentityAsync(token);
        await app.Services.MigrateBillingAsync(token);
        await app.Services.MigrateExercisesAsync(token);
        await app.Services.MigrateProgramsAsync(token);
        await app.Services.MigrateTrainingAsync(token);
        await app.Services.MigrateProgressionAsync(token);
        await app.Services.MigrateBodyAsync(token);
        await app.Services.MigrateSocialAsync(token);
        await app.Services.MigrateCoachingAsync(token);
        return app;
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public async Task PrivateProfilePersistsAndLogoutRevokesEvenACopiedCookie()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token);
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        using var client = Browser(app);
        var email = $"{Guid.NewGuid():N}@example.invalid";
        var body = new { email, password = Guid.NewGuid().ToString("N") };
        var start = await CsrfAsync(client, token);
        try
        {
            using var registration = await SendAsync(client, "auth/register", start.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
            var copied = CheckCookie(registration, "__Host-enix", "lax");
            var profile = (await registration.Content.ReadFromJsonAsync<Profile>(token))!;
            Assert.Equal(email, profile.Email);
            Assert.False(profile.Onboarded);
            Assert.Equal("", profile.DisplayName);
            using var json = JsonDocument.Parse(await registration.Content.ReadAsStringAsync(token));
            Assert.Equal(9, json.RootElement.EnumerateObject().Count());
            var csrf = await CsrfAsync(client, token);
            Assert.Equal(profile.Id, csrf.Id);
            var settings = new UpdateProfile("  Анна  ", "en", "light", "lb", "Asia/Irkutsk");
            using var oldToken = await SendAsync(client, "profile", start.Token, settings, token);
            Assert.Equal(HttpStatusCode.Forbidden, oldToken.StatusCode);
            foreach (var invalid in new object[] {
                settings with { Theme = "unknown" }, settings with { Locale = "de" },
                settings with { TimeZone = "invalid/zone" }, settings with { Unit = "gram" },
                settings with { DisplayName = "  " }, settings with { DisplayName = new string('a', 65) },
                new { settings.DisplayName, settings.Locale, settings.Theme, settings.Unit, settings.TimeZone, id = Guid.NewGuid() }
            })
            {
                using var bad = await SendAsync(client, "profile", csrf.Token, invalid, token);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            }
            Assert.Equal(profile, await client.GetFromJsonAsync<Profile>("/api/v1/profile", token));
            using var save = await SendAsync(client, "profile", csrf.Token, settings, token);
            Assert.Equal(HttpStatusCode.OK, save.StatusCode);
            var expected = new Profile(profile.Id, email, "Анна", "en", "light", "lb", "Asia/Irkutsk", true)
            {
                Entitlements = profile.Entitlements
            };
            Assert.Equal(expected, await save.Content.ReadFromJsonAsync<Profile>(token));

            using var other = Browser(app);
            var otherStart = await CsrfAsync(other, token);
            using var login = await SendAsync(other, "auth/login", otherStart.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            using var stale = Browser(app);
            stale.DefaultRequestHeaders.Add("Cookie", copied);
            Assert.Equal(expected, await stale.GetFromJsonAsync<Profile>("/api/v1/profile", token));
            using var denied = await SendAsync(client, "auth/logout", null, null, token);
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
            using var logout = await SendAsync(client, "auth/logout", csrf.Token, null, token);
            Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);

            using var replay = await stale.GetAsync("/api/v1/profile", token);
            Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
            Assert.Equal(expected, await other.GetFromJsonAsync<Profile>("/api/v1/profile", token));

            var anonymous = await CsrfAsync(client, token);
            Assert.Null(anonymous.Id);
            using var again = await SendAsync(client, "auth/login", anonymous.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            Assert.Equal(expected, await again.Content.ReadFromJsonAsync<Profile>(token));
            using var previousSessionToken = await SendAsync(client, "profile", csrf.Token, settings, token);
            Assert.Equal(HttpStatusCode.Forbidden, previousSessionToken.StatusCode);

            await db.Sessions.Where(row => row.UserId == profile.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(row => row.ExpiresAt, DateTimeOffset.UtcNow.AddDays(-1)), token);
            using var expired = await client.GetAsync("/api/v1/profile", token);
            Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);
        }
        finally
        {
            await db.Users.Where(user => user.Email == email).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public async Task ChangingAccountsRejectsStaleCommandsAndNeverAcceptsAnOwnerFromTheBody()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token);
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        using var client = Browser(app);
        var emailA = $"{Guid.NewGuid():N}@example.invalid";
        var emailB = $"{Guid.NewGuid():N}@example.invalid";
        async Task<Profile> RegisterAsync(string email)
        {
            var start = await CsrfAsync(client, token);
            var body = new { email, password = Guid.NewGuid().ToString("N") };
            using var created = await SendAsync(client, "auth/register", start.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, created.StatusCode);
            return (await created.Content.ReadFromJsonAsync<Profile>(token))!;
        }

        try
        {
            var alice = await RegisterAsync(emailA);
            var aliceCsrf = await CsrfAsync(client, token);
            using var logout = await SendAsync(client, "auth/logout", aliceCsrf.Token, null, token);
            Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
            var bob = await RegisterAsync(emailB);
            var bobCsrf = await CsrfAsync(client, token);
            Assert.Equal(bob.Id, bobCsrf.Id);
            Assert.NotEqual(alice.Id, bob.Id);
            var update = new UpdateProfile("A", "en", "light", "lb", "UTC");
            using var stale = await SendAsync(client, "profile", aliceCsrf.Token, update, token);
            Assert.Equal(HttpStatusCode.Forbidden, stale.StatusCode);
            var forged = new { userId = alice.Id, update.DisplayName, update.Locale, update.Theme, update.Unit, update.TimeZone };
            using var denied = await SendAsync(client, "profile", bobCsrf.Token, forged, token);
            Assert.Equal(HttpStatusCode.BadRequest, denied.StatusCode);
            Assert.Equal(bob, await client.GetFromJsonAsync<Profile>("/api/v1/profile", token));
            Assert.False((await db.Profiles.SingleAsync(row => row.UserId == alice.Id, token)).Onboarded);

            var stamp = Guid.NewGuid().ToString("N");
            await db.Users.Where(row => row.Id == bob.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(row => row.SecurityStamp, stamp), token);
            using var revoked = await client.GetAsync("/api/v1/profile", token);
            Assert.Equal(HttpStatusCode.Unauthorized, revoked.StatusCode);
        }
        finally
        {
            await db.Users.Where(user => user.Email == emailA || user.Email == emailB)
                .ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public async Task SignInUsesGenericFailuresAndThrottlesTheNormalizedIdentifier()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token);
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        var email = $"{Guid.NewGuid():N}@example.invalid";
        var body = new { email, password = Guid.NewGuid().ToString("N") };
        using var client = Browser(app);
        using var second = Browser(app);
        var csrf = await CsrfAsync(client, token);
        var anonymous = await CsrfAsync(second, token);
        try
        {
            using var unknown = await SendAsync(second, "auth/login", anonymous.Token, body, token);
            Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
            using var registration = await SendAsync(client, "auth/register", csrf.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
            using var duplicate = await SendAsync(second, "auth/register", anonymous.Token, body, token);
            Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
            Assert.DoesNotContain(email, await duplicate.Content.ReadAsStringAsync(token));
            for (var i = 0; i < 6; i++)
            {
                var invalid = new { email = email.ToUpperInvariant(), password = "wrong" };
                using var attempt = await SendAsync(second, "auth/login", anonymous.Token, invalid, token);
                Assert.Equal(i == 5 ? HttpStatusCode.TooManyRequests : HttpStatusCode.Unauthorized, attempt.StatusCode);
                var failure = await attempt.Content.ReadAsStringAsync(token);
                Assert.DoesNotContain(email, failure, StringComparison.OrdinalIgnoreCase);
                Assert.DoesNotContain("wrong", failure);
            }
        }
        finally
        {
            await db.Users.Where(user => user.Email == email).ExecuteDeleteAsync(CancellationToken.None);
        }
    }
}
