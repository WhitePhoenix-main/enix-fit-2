using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Coaching;
using EnixFit.Programs;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static CoachCommand CoachInviteAction(int revision, string code) =>
        CoachAction(revision, "invite") with { Code = code, Alias = "  Trainer " };

    private static CoachCommand CoachClaimAction(int revision, string code) =>
        CoachAction(revision, "claim") with { Code = code, Alias = " Athlete ", Results = false, Feedback = false };

    private static async Task DeniedRoomAsync(LibraryOwner actor, Guid linkId, CancellationToken ct)
    {
        using var denied = await GetCoachRoomAsync(actor, linkId, ct);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        Assert.DoesNotContain("assignments", await denied.Content.ReadAsStringAsync(ct));
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    public async Task CoachEndpointsDoNotExistOutsideDevelopment(string environment)
    {
        await using var app = new ApiFactory(environment: environment);
        using var client = Browser(app);
        using var denied = await client.GetAsync(CoachPath, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        var routes = app.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();
        Assert.DoesNotContain(routes, r => r.RoutePattern.RawText?.StartsWith(CoachPath, StringComparison.Ordinal) == true);
    }

    [Fact]
    public async Task CoachingRoutesRequireAuthorizationAndStrictSchema()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync(CoachPath, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var room = await client.GetAsync($"{CoachPath}/links/{Guid.NewGuid()}", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, room.StatusCode);
        using var post = await client.PostAsJsonAsync(CoachPath + "/operations", new { }, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, post.StatusCode);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var paths = schema.RootElement.GetProperty("paths");
        foreach (var (suffix, method) in new[] { ("", "get"), ("/operations", "post"), ("/links/{id}", "get") })
        {
            var operation = paths.GetProperty(CoachPath + suffix).GetProperty(method);
            Assert.True(operation.GetProperty("security")[0].TryGetProperty("Session", out _));
            var headers = operation.GetProperty("parameters").EnumerateArray()
                .Where(param => param.GetProperty("required").GetBoolean())
                .Select(param => param.GetProperty("name").GetString()).ToArray();
            Assert.Contains("X-Expected-Actor", headers);
            Assert.Equal(method == "post", headers.Contains("X-CSRF-TOKEN"));
        }
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var name in new[] { "CoachBook", "CoachCommand", "CoachEdit", "CoachInvite", "CoachRoom",
            "CoachLink", "CoachNotice", "CoachAssignment", "CoachMessage", "CoachWorkout", "CoachSlot", "CoachProposal" })
        {
            var model = models.GetProperty(name);
            var fields = model.GetProperty("properties");
            var required = model.GetProperty("required").EnumerateArray().Select(p => p.GetString()).ToArray();
            var optional = fields.EnumerateObject().Select(p => p.Name).Except(required).ToArray();
            if (name is "CoachCommand" or "CoachLink")
                Assert.Equal(["setDetails"], optional);
            else Assert.Empty(optional);
            if (name == "CoachCommand") continue;
            foreach (var field in new[] { "code", "ownerId", "programId", "coachId", "clientId", "email",
                "notes", "recovery", "body", "timeZone" })
                Assert.False(fields.TryGetProperty(field, out _));
        }
        Assert.Equal(16, models.GetProperty("CoachCommand").GetProperty("properties").GetProperty("action")
            .GetProperty("enum").GetArrayLength());
        Assert.DoesNotContain("string", models.GetProperty("CoachEdit").GetProperty("properties")
            .GetProperty("weight").GetProperty("type").GetRawText());
        Assert.DoesNotContain(models.GetProperty("PlanSlot").GetProperty("required").EnumerateArray(),
            property => property.GetString() == "coachDay");
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task C01_CoachingRequiresExplicitClaimsAndDoesNotInheritFriendship() =>
        WithCoachOwnersAsync(async (coach, client, outsider, ct) =>
        {
            await BefriendAsync(coach, client, ct);
            Assert.Empty((await CoachBookAsync(client, ct)).Links);
            var secret = NewInviteCode();
            var invitation = CoachInviteAction(0, secret);
            var first = await ApplyCoachAsync(coach, invitation, ct);
            Assert.Equal("Trainer", first.Invite!.Alias);
            Assert.DoesNotContain(secret, invitation.ToString());
            Assert.DoesNotContain(secret, JsonSerializer.Serialize(first));
            await RejectCoachAsync(coach, CoachClaimAction(1, secret), ct);
            await RejectCoachAsync(coach, CoachInviteAction(1, NewInviteCode()), ct,
                HttpStatusCode.Conflict, "active_invite");
            await RejectCoachAsync(coach, invitation with { Code = NewInviteCode() }, ct,
                HttpStatusCode.Conflict, "operation_reused");
            await RejectCoachAsync(outsider, CoachAction(0, "cancelInvite", first.Invite.Id), ct);
            var claim = CoachClaimAction(0, secret);
            var pending = await ApplyCoachAsync(client, claim, ct);
            var link = Assert.Single(pending.Links);
            Assert.Equal(new CoachLink(link.Id, false, "Trainer", "Athlete", "pending", false, false), link);
            Assert.Empty(pending.Notices);
            await RejectCoachAsync(outsider, CoachClaimAction(0, secret), ct);
            await DeniedRoomAsync(coach, link.Id, ct);
            await DeniedRoomAsync(client, link.Id, ct);
            var book = await CoachBookAsync(coach, ct);
            Assert.Null(book.Invite);
            Assert.Equal(2, book.Revision);
            Assert.DoesNotContain(client.Id.ToString(), JsonSerializer.Serialize(book));
            Assert.DoesNotContain("Bob", JsonSerializer.Serialize(book));
            var notification = Assert.Single(book.Notices);
            Assert.Equal("request", notification.Kind);
            Assert.False(notification.Seen);
            await RejectCoachAsync(client, CoachAction(1, "seen", notification.Id), ct);
            await RejectCoachAsync(client, CoachAction(1, "accept", link.Id), ct);
            await RejectCoachAsync(coach, CoachAction(2, "assign", link.Id, Guid.NewGuid(), 1), ct);
            await RejectCoachAsync(coach, CoachAction(1, "accept", link.Id), ct,
                HttpStatusCode.Conflict, "stale_revision");
            var marked = await ApplyCoachAsync(coach, CoachAction(2, "seen", notification.Id), ct);
            Assert.True(Assert.Single(marked.Notices).Seen);
            var accepted = await ApplyCoachAsync(coach, CoachAction(3, "accept", link.Id), ct);
            Assert.Empty(accepted.Notices);
            Assert.Equal("active", Assert.Single(accepted.Links).Status);
            var active = await CoachRoomAsync(client, link.Id, ct);
            Assert.False(active.Link.Results);
            Assert.False(active.Link.Feedback);
            Assert.Equal(2, active.Revision);
            Assert.Equal("accepted", Assert.Single((await CoachBookAsync(client, ct)).Notices).Kind);
            await DeniedRoomAsync(outsider, link.Id, ct);
            await RejectCoachAsync(outsider, CoachAction(0, "revoke", link.Id), ct);
            Assert.Null((await ApplyCoachAsync(coach, invitation, ct, applied: 1)).Invite);
            Assert.Equal("active", Assert.Single((await ApplyCoachAsync(client, claim, ct, applied: 1)).Links).Status);
            var removed = await ApplyCoachAsync(client, CoachAction(2, "revoke", link.Id), ct);
            Assert.Empty(removed.Links);
            Assert.Empty(removed.Notices);
            await RejectCoachAsync(client, claim, ct);
            Assert.Single((await SocialAsync(coach, ct)).Contacts);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ClaimRaceHasOneWinnerAndPendingCannotBeConfirmedByTheClient() =>
        WithCoachOwnersAsync(async (coach, b, c, ct) =>
        {
            var secret = NewInviteCode();
            await ApplyCoachAsync(coach, CoachInviteAction(0, secret), ct);
            var attempts = await Task.WhenAll(SendCoachAsync(b, CoachClaimAction(0, secret), ct),
                SendCoachAsync(c, CoachClaimAction(0, secret), ct));
            using var ok = Assert.Single(attempts, r => r.StatusCode == HttpStatusCode.OK);
            using var missing = Assert.Single(attempts, r => r.StatusCode == HttpStatusCode.NotFound);
            var client = (await CoachBookAsync(b, ct)).Links.Length == 1 ? b : c;
            var id = Assert.Single((await CoachBookAsync(coach, ct)).Links).Id;
            await RejectCoachAsync(coach, CoachAction(2, "cancel", id), ct);
            await RejectCoachAsync(client, CoachAction(1, "decline", id), ct);
            var reverse = NewInviteCode();
            await ApplyCoachAsync(client, CoachInviteAction(1, reverse), ct);
            await RejectCoachAsync(coach, CoachClaimAction(2, reverse), ct);
            await ApplyCoachAsync(coach, CoachAction(2, "decline", id), ct);
            var fresh = Assert.Single((await ApplyCoachAsync(coach, CoachClaimAction(3, reverse), ct)).Links);
            Assert.NotEqual(id, fresh.Id);
            await ApplyCoachAsync(coach, CoachAction(4, "cancel", fresh.Id), ct);
            Assert.Empty((await CoachBookAsync(client, ct)).Links);
            Assert.Empty((await CoachBookAsync(client, ct)).Notices);
            await RejectCoachAsync(client, CoachInviteAction(5, secret), ct);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task CoachingRejectsUnknownMissingAndPrivilegedFieldsBeforeAnyChange() =>
        WithCoachOwnersAsync(async (a, b, _, ct) =>
        {
            var secret = NewInviteCode();
            var invite = CoachInviteAction(0, secret);
            var command = CoachClaimAction(0, secret);
            using var mismatch = await SendCoachAsync(a, invite, ct, expected: b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
            using var csrf = await SendCoachAsync(a, invite, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var missing = await a.Client.GetAsync(CoachPath, ct);
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
            using var actor = await GetCoachRoomAsync(a, Guid.NewGuid(), ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, actor.StatusCode);
            var raw = JsonSerializer.Serialize(invite, JsonSerializerOptions.Web);
            var edit = new CoachEdit(Guid.NewGuid(), Guid.NewGuid(), 1, null, 2, 4);
            var proposal = CoachAction(0, "propose", Guid.NewGuid()) with { Edit = edit };
            var rawProposal = JsonSerializer.Serialize(proposal, JsonSerializerOptions.Web);
            foreach (object invalid in new object[]
            {
                "null", "{", raw.Replace("\"id\":null,", ""), raw.Replace("\"edit\":null", "\"clientId\":null"),
                "{\"action\":\"invite\"," + raw[1..], raw.Replace("\"baseRevision\":0", "\"baseRevision\":\"0\""),
                rawProposal.Replace("\"weight\":null,", ""), rawProposal.Replace("\"weight\":null", "\"weight\":\"3\""),
                rawProposal.Replace("\"weight\":null", "\"weight\":null,\"trainer\":true"),
                invite with { Alias = " \n" }, invite with { Alias = new string('a', 37) },
                invite with { Alias = "b\tc" }, invite with { ProgramId = a.Id }, invite with { Code = "bad" },
                invite with { Results = true }, invite with { Id = b.Id }, invite with { Text = "text" },
                invite with { OperationId = Guid.Empty }, invite with { BaseRevision = -1 },
                command with { Feedback = true }, command with { Feedback = null }, command with { Results = null },
                command with { Edit = edit }, CoachAction(0, "approve"), CoachAction(0, "propose", b.Id),
                CoachAction(0, "comment", a.Id) with { Version = 1, WorkoutId = b.Id, Text = new string('x', 701) },
                CoachAction(0, "comment", a.Id) with { Version = 1, WorkoutId = b.Id, Text = "a\nb" },
                CoachAction(0, "assign", b.Id, b.Id, 0), CoachAction(0, "unknown")
            })
                await RejectCoachAsync(a, invalid, ct, HttpStatusCode.BadRequest, "invalid_request");
            await RejectCoachAsync(a, command with { Code = "invalid" }, ct);
            Assert.Equal(0, (await CoachBookAsync(a, ct)).Revision);
        });
}
