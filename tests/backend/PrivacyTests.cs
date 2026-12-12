using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private sealed class PrivacyFixture(ApiFactory app, LibraryOwner owner, LibraryOwner peer,
        Credentials credentials, string cookie, InviteClock clock, PhotoTestObjects storage)
    {
        public ApiFactory App => app;
        public LibraryOwner Owner => owner;
        public LibraryOwner Peer => peer;
        public Credentials Credentials => credentials;
        public string Cookie => cookie;
        public InviteClock Clock => clock;
        public PhotoTestObjects Storage => storage;

        public async Task<DateTimeOffset> DeleteAsync(CancellationToken token)
        {
            using var response = await PersonalAsync(owner, "deletion",
                new DeletionRequest { Password = credentials.Password, Confirm = true }, token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<DeletionStatus>(token))!.DeleteAt;
        }

        public Task<HttpResponseMessage> DownloadAsync(CancellationToken token) =>
            PersonalAsync(owner, "export", new ExportRequest { Password = credentials.Password }, token);

        public async Task<bool> PurgeAsync(CancellationToken token)
        {
            await using var scope = app.Services.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<AccountPurge>().RemoveAsync(owner.Id, token);
        }
    }

    private static async Task<HttpResponseMessage> PersonalAsync(LibraryOwner actor, string operation, object input,
        CancellationToken token, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/account/" + operation);
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        request.Content = JsonContent.Create(input);
        var response = await actor.Client.SendAsync(request, token);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task WithPrivacyAsync(Func<PrivacyFixture, CancellationToken, Task> test,
        Action<IServiceCollection>? configure = null, bool realBilling = false)
    {
        var token = TestContext.Current.CancellationToken;
        var clock = new InviteClock();
        var storage = new PhotoTestObjects();
        await using var app = await MigratedAppAsync(token, services =>
        {
            services.AddSingleton<IPhotoObjects>(storage);
            // Advance only the deletion policy clock. Authentication and CSRF remain on real time.
            services.AddScoped<IAccountService>(sp => ActivatorUtilities.CreateInstance<AccountService>(sp, clock));
            services.AddScoped(sp => ActivatorUtilities.CreateInstance<AccountPurge>(sp, clock));
            configure?.Invoke(services);
        }, Environments.Development, realBilling);
        using var a = Browser(app);
        using var b = Browser(app);
        var ids = new List<Guid>();

        async Task<(LibraryOwner Actor, Credentials Login, string Cookie)> RegisterAsync(HttpClient client)
        {
            var csrf = await CsrfAsync(client, token);
            var login = new Credentials
            {
                Email = $"{Guid.NewGuid():N}@example.invalid",
                Password = Guid.NewGuid().ToString("N")
            };
            using var created = await SendAsync(client, "auth/register", csrf.Token, login, token);
            Assert.Equal(HttpStatusCode.OK, created.StatusCode);
            var cookie = CheckCookie(created, "__Host-enix", "lax");
            var user = (await created.Content.ReadFromJsonAsync<Profile>(token))!;
            ids.Add(user.Id);
            var actor = new LibraryOwner(client, user.Id, (await CsrfAsync(client, token)).Token);
            return (actor, login, cookie);
        }

        try
        {
            var (owner, login, cookie) = await RegisterAsync(a);
            var peer = await RegisterAsync(b);
            await test(new PrivacyFixture(app, owner, peer.Actor, login, cookie, clock, storage), token);
        }
        finally
        {
            await using var scope = app.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
            await db.Users.Where(u => ids.Contains(u.Id)).ExecuteDeleteAsync(CancellationToken.None);
            var body = scope.ServiceProvider.GetRequiredService<BodyStore>();
            await body.PhotoDeletes.Where(p => ids.Contains(p.OwnerId)).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    [Fact]
    public async Task PrivacyRequiresSessionAndActorAndDeletionIsDevelopmentOnly()
    {
        var token = TestContext.Current.CancellationToken;
        await using var prod = new ApiFactory(environment: Environments.Production);
        using var outside = Browser(prod);
        var routes = prod.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();
        Assert.DoesNotContain(routes, r => r.RoutePattern.RawText?.Contains("deletion", StringComparison.Ordinal) == true);
        Assert.DoesNotContain(prod.Services.GetServices<IHostedService>(), service => service is AccountPurgeWorker);
        await using var app = new ApiFactory(environment: Environments.Development);
        using var anon = Browser(app);
        using var doc = JsonDocument.Parse(await anon.GetStringAsync("/openapi/v1.json", token));
        var paths = doc.RootElement.GetProperty("paths");
        foreach (var route in new[] { "account/export", "account/deletion", "auth/cancel-deletion" })
        {
            var post = paths.GetProperty("/api/v1/" + route).GetProperty("post");
            var headers = post.GetProperty("parameters").EnumerateArray()
                .Where(h => h.GetProperty("required").GetBoolean()).Select(h => h.GetProperty("name").GetString())
                .ToArray();
            Assert.Contains("X-CSRF-TOKEN", headers);
            if (route == "auth/cancel-deletion")
            {
                Assert.DoesNotContain("X-Expected-Actor", headers);
                using var bad = await SendAsync(anon, route, null, new { }, token);
                Assert.Equal(HttpStatusCode.Forbidden, bad.StatusCode);
                continue;
            }
            Assert.Contains("X-Expected-Actor", headers);
            Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
            using var denied = await SendAsync(anon, route, null, new { }, token);
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            if (route.EndsWith("export", StringComparison.Ordinal))
                Assert.Equal("binary", post.GetProperty("responses").GetProperty("200").GetProperty("content")
                    .GetProperty("application/zip").GetProperty("schema").GetProperty("format").GetString());
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task CredentialsAndConfirmationCannotBeReplacedByCookiesAndRepeatsAreThrottled() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var secret = f.Credentials.Password;
            var deletion = new DeletionRequest { Confirm = true, Password = secret };
            var export = new ExportRequest { Password = secret };
            Assert.DoesNotContain(secret, deletion.ToString());
            Assert.DoesNotContain(secret, export.ToString());
            foreach (var (name, body) in new (string, object)[] { ("deletion", deletion), ("export", export) })
            {
                using var wrong = await PersonalAsync(f.Owner, name, body, ct, f.Peer.Id);
                Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
                using var missing = await PersonalAsync(f.Owner, name, body, ct, csrf: false);
                Assert.Equal(HttpStatusCode.Forbidden, missing.StatusCode);
                using var forged = await PersonalAsync(f.Owner, name, new { password = secret, id = f.Peer.Id }, ct);
                Assert.Equal(HttpStatusCode.BadRequest, forged.StatusCode);
            }
            using var refused = await PersonalAsync(f.Owner, "deletion", new { confirm = false, password = secret }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            for (int i = 0; i < 7; i++)
            {
                using var invalid = await PersonalAsync(f.Owner, i == 0 ? "deletion" : "export",
                    i == 0 ? new { password = "wrong", confirm = true } : (object)new { password = "wrong" }, ct);
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
            using var limited = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
            Assert.Equal(f.Owner.Id, (await CsrfAsync(f.Owner.Client, ct)).Id);
        });
}
