using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using EnixFit.Identity;
using EnixFit.Social;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string SocialPath = "/api/v1/social";

    private static async Task WithSocialOwnersAsync(
        Func<LibraryOwner, LibraryOwner, LibraryOwner, CancellationToken, Task> test,
        Action<IServiceCollection>? configure = null)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(ct, configure);
        await using var scope = app.Services.CreateAsyncScope();
        var identity = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        var emails = new List<string>();
        async Task<LibraryOwner> RegisterAsync(HttpClient client, string name, string zone)
        {
            var email = $"{Guid.NewGuid():N}@example.invalid";
            emails.Add(email);
            var csrf = await CsrfAsync(client, ct);
            var credentials = new { email, password = Guid.NewGuid().ToString("N") };
            using var created = await SendAsync(client, "auth/register", csrf.Token, credentials, ct);
            Assert.Equal(HttpStatusCode.OK, created.StatusCode);
            var profile = (await created.Content.ReadFromJsonAsync<Profile>(ct))!;
            var owner = new LibraryOwner(client, profile.Id, (await CsrfAsync(client, ct)).Token);
            await owner.SaveAsync<Profile>("profile", new UpdateProfile(name, "en", "dark", "kg", zone), ct);
            return owner;
        }

        using var a = Browser(app);
        using var b = Browser(app);
        using var c = Browser(app);
        try
        {
            await test(await RegisterAsync(a, "Alice", "Asia/Irkutsk"),
                await RegisterAsync(b, "Bob", "America/New_York"), await RegisterAsync(c, "Carol", "UTC"), ct);
        }
        finally
        {
            await identity.Users.Where(user => emails.Contains(user.Email!)).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    private static SocialCommand SocialAction(int revision, string action, Guid? id = null, Guid? programId = null,
        int? version = null) => new(Guid.NewGuid(), revision, action, id, null, null, null, programId, version);

    private static string NewInviteCode() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));

    private static async Task<SocialBook> SocialAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, SocialPath);
        request.Headers.Add("X-Expected-Actor", actor.Id.ToString());
        using var response = await actor.Client.SendAsync(request, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var book = (await response.Content.ReadFromJsonAsync<SocialBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    private static async Task<HttpResponseMessage> GetShareAsync(LibraryOwner actor, Guid id, CancellationToken ct,
        Guid? expected = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{SocialPath}/shares/{id}");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<HttpResponseMessage> SendSocialAsync(LibraryOwner actor, object body,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, SocialPath + "/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = body is string raw ? new StringContent(raw, Encoding.UTF8, "application/json")
            : JsonContent.Create(body);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<SocialBook> ApplySocialAsync(LibraryOwner actor, SocialCommand command,
        CancellationToken ct, int? applied = null)
    {
        using var response = await SendSocialAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        var book = (await response.Content.ReadFromJsonAsync<SocialBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        Assert.Equal((applied ?? book.Revision).ToString(), Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        return book;
    }

    private static async Task<Guid> BefriendAsync(LibraryOwner creator, LibraryOwner claimer, CancellationToken ct)
    {
        var code = NewInviteCode();
        var invite = SocialAction((await SocialAsync(creator, ct)).Revision, "invite") with
        {
            Code = code,
            Alias = "Creator"
        };
        await ApplySocialAsync(creator, invite, ct);
        var claim = SocialAction((await SocialAsync(claimer, ct)).Revision, "claim") with
        {
            Code = code,
            Alias = "Claimer"
        };
        var requested = await ApplySocialAsync(claimer, claim, ct);
        var contact = Assert.Single(requested.Contacts, row => row.Status == "outgoing");
        var revision = (await SocialAsync(creator, ct)).Revision;
        await ApplySocialAsync(creator, SocialAction(revision, "accept", contact.Id), ct);
        return contact.Id;
    }
}
