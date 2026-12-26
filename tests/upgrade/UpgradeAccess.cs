using System.Net;
using System.Net.Http.Json;
using EnixFit.Identity;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task<LibraryOwner> UpgradeActorAsync(HttpClient client, string label,
        bool register, string nonce, CancellationToken token)
    {
        Assert.True(Guid.TryParseExact(nonce, "N", out _));
        var email = $"{label}-{nonce}@example.invalid";
        var csrf = await CsrfAsync(client, token);
        var path = register ? "auth/register" : "auth/login";
        var body = new { email, password = Environment.GetEnvironmentVariable("ENIX_UPGRADE_" + label) ?? throw new InvalidOperationException() };
        using var created = await SendAsync(client, path, csrf.Token, body, token);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var profile = (await client.GetFromJsonAsync<Profile>("/api/v1/profile", token))!;
        var owner = new LibraryOwner(client, profile.Id, (await CsrfAsync(client, token)).Token);
        if (register) await owner.SaveAsync<Profile>("profile",
            new UpdateProfile(label, "ru", "dark", "kg", "UTC"), token);
        return owner;
    }
}
