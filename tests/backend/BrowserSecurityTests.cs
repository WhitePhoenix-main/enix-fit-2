using System.Net;
using System.Net.Http.Json;
using EnixFit.Identity;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed class BrowserSecurityTests
{
    internal static HttpClient Browser(ApiFactory app)
    {
        var client = app.CreateClient(new() { BaseAddress = new("https://localhost"), AllowAutoRedirect = false });
        client.DefaultRequestHeaders.Add("Origin", "https://localhost");
        return client;
    }

    internal static async Task<CsrfToken> CsrfAsync(HttpClient client, CancellationToken token)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf", token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return (await response.Content.ReadFromJsonAsync<CsrfToken>(token))!;
    }

    internal static async Task<HttpResponseMessage> SendAsync(HttpClient client, string path,
        string? csrf, object? body, CancellationToken token)
    {
        var replace = path == "profile" || path.EndsWith("/note", StringComparison.Ordinal) ||
            path.StartsWith("gyms/", StringComparison.Ordinal);
        using var request = new HttpRequestMessage(replace ? HttpMethod.Put : HttpMethod.Post,
            "/api/v1/" + path);
        if (csrf != null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        if (body != null) request.Content = JsonContent.Create(body);
        var response = await client.SendAsync(request, token);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    internal static string CheckCookie(HttpResponseMessage response, string name, string sameSite)
    {
        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"),
            value => value.StartsWith(name + "=", StringComparison.Ordinal));
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=" + sameSite, cookie, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("domain=", cookie, StringComparison.OrdinalIgnoreCase);
        return cookie.Split(';')[0];
    }

    [Fact]
    public async Task PrivateApiRequiresHttpsAndAuthentication()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory();
        using var insecure = app.CreateClient();
        using var denied = await insecure.GetAsync("/api/v1/auth/csrf", token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        using var client = Browser(app);
        using var profile = await client.GetAsync("/api/v1/profile", token);
        Assert.Equal(HttpStatusCode.Unauthorized, profile.StatusCode);
        Assert.True(profile.Headers.CacheControl?.NoStore);
        Assert.Null(profile.Headers.Location);
        using var update = await SendAsync(client, "profile", null, new { }, token);
        Assert.Equal(HttpStatusCode.Unauthorized, update.StatusCode);
    }

    [Theory]
    [InlineData("auth/register")]
    [InlineData("auth/login")]
    public async Task CredentialCommandsRequireBothOriginAndToken(string path)
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory();
        using var client = Browser(app);
        using var first = await client.GetAsync("/api/v1/auth/csrf", token);
        CheckCookie(first, "__Host-enix-csrf", "strict");
        var csrf = await CsrfAsync(client, token);
        Assert.Null(csrf.Id);
        using var missing = await SendAsync(client, path, null, new { }, token);
        Assert.Equal(HttpStatusCode.Forbidden, missing.StatusCode);
        using var invalid = await SendAsync(client, path, "invalid", new { }, token);
        Assert.Equal(HttpStatusCode.Forbidden, invalid.StatusCode);
        client.DefaultRequestHeaders.Remove("Origin");
        using var absent = await SendAsync(client, path, csrf.Token, new { }, token);
        Assert.Equal(HttpStatusCode.Forbidden, absent.StatusCode);
        client.DefaultRequestHeaders.Add("Origin", "https://unrelated.invalid");
        using var foreign = await SendAsync(client, path, csrf.Token, new { }, token);
        Assert.Equal(HttpStatusCode.Forbidden, foreign.StatusCode);
    }

    [Fact]
    public async Task InvalidBodiesFailBeforeDatabaseAccess()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory();
        using var client = Browser(app);
        var csrf = await CsrfAsync(client, token);
        foreach (var input in new object[] {
            new { email = "new@example.invalid", password = "short" },
            new { email = "new@example.invalid", password = new string('a', 129) },
            new { email = "someone", password = "sufficiently long test" },
            new { email = "new@example.invalid", password = "sufficiently long test", role = "trainer" }
        })
        {
            using var invalid = await SendAsync(client, "auth/register", csrf.Token, input, token);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        }
    }

    [Fact]
    public async Task AttemptsAreLimitedBeforeCredentialProcessing()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory();
        using var client = Browser(app);
        for (var i = 0; i < 30; i++)
        {
            using var blocked = await SendAsync(client, "auth/login", null, null, token);
            Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        }
        using var response = await SendAsync(client, "auth/register", null, null, token);
        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
    }
}
