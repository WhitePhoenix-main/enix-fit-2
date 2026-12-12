using System.Net;
using System.Net.Http.Json;
using System.Text;
using EnixFit.Identity;
using EnixFit.Coaching;
using EnixFit.Programs;
using Microsoft.Extensions.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string CoachPath = "/api/v1/coaching";

    private static async Task WithCoachOwnersAsync(
        Func<LibraryOwner, LibraryOwner, LibraryOwner, CancellationToken, Task> test,
        Action<IServiceCollection>? configure = null)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(ct, configure, Environments.Development);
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

    private static CoachCommand CoachAction(int revision, string action, Guid? id = null, Guid? programId = null,
        int? version = null) => new(Guid.NewGuid(), revision, action, id, null, null, null, null, programId, version, null, null, null);

    private static async Task<CoachBook> CoachBookAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, CoachPath);
        request.Headers.Add("X-Expected-Actor", actor.Id.ToString());
        using var response = await actor.Client.SendAsync(request, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var book = (await response.Content.ReadFromJsonAsync<CoachBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    private static async Task<HttpResponseMessage> GetCoachRoomAsync(LibraryOwner actor, Guid id, CancellationToken ct,
        Guid? expected = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{CoachPath}/links/{id}");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<HttpResponseMessage> SendCoachAsync(LibraryOwner actor, object body,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, CoachPath + "/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = body is string raw ? new StringContent(raw, Encoding.UTF8, "application/json")
            : JsonContent.Create(body);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<CoachBook> ApplyCoachAsync(LibraryOwner actor, CoachCommand command,
        CancellationToken ct, int? applied = null)
    {
        using var response = await SendCoachAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        var book = (await response.Content.ReadFromJsonAsync<CoachBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        Assert.Equal((applied ?? book.Revision).ToString(), Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        return book;
    }

    private static async Task RejectCoachAsync(LibraryOwner actor, object payload, CancellationToken ct,
        HttpStatusCode expected = HttpStatusCode.NotFound, string code = "not_found")
    {
        using var denied = await SendCoachAsync(actor, payload, ct);
        Assert.Equal(expected, denied.StatusCode);
        Assert.False(denied.Headers.Contains("X-Operation-Id"));
        var text = await denied.Content.ReadAsStringAsync(ct);
        if (payload is CoachCommand { Code.Length: 64 } command)
            Assert.DoesNotContain(command.Code, text);
        using var json = System.Text.Json.JsonDocument.Parse(text);
        Assert.Equal(code, json.RootElement.GetProperty("code").GetString());
    }

    private static async Task<CoachRoom> CoachRoomAsync(LibraryOwner actor, Guid linkId, CancellationToken ct)
    {
        using var response = await GetCoachRoomAsync(actor, linkId, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var room = (await response.Content.ReadFromJsonAsync<CoachRoom>(ct))!;
        Assert.Equal(actor.Id, room.UserId);
        Assert.Equal(linkId, room.Link.Id);
        return room;
    }

    private static async Task<CoachBook> CoachActionAsync(LibraryOwner actor, string action, Guid id,
        CancellationToken ct, CoachEdit? edit = null) =>
        await ApplyCoachAsync(actor, CoachAction((await CoachBookAsync(actor, ct)).Revision, action, id) with
        {
            Edit = edit
        }, ct);

    private static async Task<Guid> ConnectCoachAsync(LibraryOwner coach, LibraryOwner client, CancellationToken ct,
        bool results = true, bool feedback = true)
    {
        var code = NewInviteCode();
        await ApplyCoachAsync(coach, CoachAction((await CoachBookAsync(coach, ct)).Revision, "invite") with
        {
            Code = code,
            Alias = "Coach"
        }, ct);
        var claimed = await ApplyCoachAsync(client, CoachAction((await CoachBookAsync(client, ct)).Revision, "claim") with
        {
            Code = code,
            Alias = "Client",
            Results = results,
            Feedback = feedback
        }, ct);
        var link = Assert.Single(claimed.Links, x => x.Status == "pending");
        await CoachActionAsync(coach, "accept", link.Id, ct);
        return link.Id;
    }

    private static async Task<CoachAssignment> AssignCoachAsync(LibraryOwner coach, LibraryOwner client, Guid linkId,
        Guid programId, int version, CancellationToken ct, bool take = true)
    {
        var before = (await CoachRoomAsync(coach, linkId, ct)).Assignments.Select(a => a.Id).ToHashSet();
        await ApplyCoachAsync(coach, CoachAction((await CoachBookAsync(coach, ct)).Revision, "assign", linkId,
            programId, version), ct);
        var row = Assert.Single((await CoachRoomAsync(client, linkId, ct)).Assignments, a => !before.Contains(a.Id));
        if (!take) return row;
        await CoachActionAsync(client, "take", row.Id, ct);
        return Assert.Single((await CoachRoomAsync(client, linkId, ct)).Assignments, a => a.Id == row.Id);
    }
}
