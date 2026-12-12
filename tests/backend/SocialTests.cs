using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Body;
using EnixFit.Identity;
using EnixFit.Social;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static SocialCommand Invitation(int revision, string code, string alias = "Teammate") =>
        SocialAction(revision, "invite") with { Code = code, Alias = alias };

    private static SocialCommand Claim(int revision, string code, string alias = "Visitor") =>
        SocialAction(revision, "claim") with { Code = code, Alias = alias };

    private static async Task RejectSocialAsync(LibraryOwner actor, object payload, CancellationToken ct,
        HttpStatusCode expected = HttpStatusCode.NotFound, string code = "not_found")
    {
        using var denied = await SendSocialAsync(actor, payload, ct);
        Assert.Equal(expected, denied.StatusCode);
        Assert.False(denied.Headers.Contains("X-Operation-Id"));
        var text = await denied.Content.ReadAsStringAsync(ct);
        if (payload is SocialCommand { Code.Length: 64 } command)
            Assert.DoesNotContain(command.Code, text);
        using var json = JsonDocument.Parse(text);
        Assert.Equal(code, json.RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task SocialRoutesRequireOwnerAndExposeOnlyThePublicContract()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync(SocialPath, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var link = await client.GetAsync($"{SocialPath}/shares/{Guid.NewGuid()}", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, link.StatusCode);
        using var post = await client.PostAsJsonAsync(SocialPath + "/operations", Invitation(0, NewInviteCode()), ct);
        Assert.Equal(HttpStatusCode.Unauthorized, post.StatusCode);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var paths = schema.RootElement.GetProperty("paths");
        foreach (var (suffix, method) in new[] { ("", "get"), ("/operations", "post"), ("/shares/{id}", "get") })
        {
            var operation = paths.GetProperty(SocialPath + suffix).GetProperty(method);
            Assert.True(operation.GetProperty("security")[0].TryGetProperty("Session", out _));
            var headers = operation.GetProperty("parameters").EnumerateArray()
                .Where(param => param.GetProperty("required").GetBoolean())
                .Select(param => param.GetProperty("name").GetString()).ToArray();
            Assert.Contains("X-Expected-Actor", headers);
            Assert.Equal(method == "post", headers.Contains("X-CSRF-TOKEN"));
        }
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var name in new[] { "SocialBook", "SocialContact", "SocialInvite", "SocialShare", "SharePreview",
            "SocialCommand" })
        {
            var model = models.GetProperty(name);
            Assert.Equal(model.GetProperty("properties").EnumerateObject().Count(),
                model.GetProperty("required").GetArrayLength());
            if (name == "SocialCommand") continue;
            foreach (var field in new[] { "code", "digest", "ownerId", "programId", "senderId", "recipientId", "email" })
                Assert.False(model.GetProperty("properties").TryGetProperty(field, out _));
        }
        var command = models.GetProperty("SocialCommand").GetProperty("properties");
        Assert.Equal(11, command.GetProperty("action").GetProperty("enum").GetArrayLength());
        Assert.DoesNotContain("string", command.GetProperty("version").GetProperty("type").GetRawText());
        Assert.Equal(3, models.GetProperty("SocialContact").GetProperty("properties").GetProperty("status")
            .GetProperty("enum").GetArrayLength());
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task D01_OneTimeCodeDoesNotDiscloseNamesUntilBothFriendshipAndConsentExist() =>
        WithSocialOwnersAsync(async (a, b, outsider, ct) =>
        {
            Assert.False((await SocialAsync(a, ct)).ShowName);
            var consent = SocialAction(0, "visibility") with { ShowName = true };
            await ApplySocialAsync(a, consent, ct);
            var code = NewInviteCode();
            var create = Invitation(1, code, "  Runner  ");
            Assert.DoesNotContain(code, create.ToString());
            using var issued = await SendSocialAsync(a, create, ct);
            Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
            var json = await issued.Content.ReadAsStringAsync(ct);
            Assert.DoesNotContain(code, json);
            Assert.DoesNotContain("Alice", json);
            var first = JsonSerializer.Deserialize<SocialBook>(json, JsonSerializerOptions.Web)!;
            Assert.Equal("Runner", first.Invite!.Alias);
            Assert.Equal(2, first.Revision);
            Assert.Null((await SocialAsync(b, ct)).Invite);
            await RejectSocialAsync(a, Claim(2, code), ct);
            await RejectSocialAsync(a, Invitation(2, NewInviteCode()), ct, HttpStatusCode.Conflict, "active_invite");
            await RejectSocialAsync(outsider, SocialAction(0, "cancelInvite", first.Invite.Id), ct);
            var request = Claim(0, code, "Climber");
            var outgoing = await ApplySocialAsync(b, request, ct);
            var sent = Assert.Single(outgoing.Contacts);
            Assert.Equal(new SocialContact(sent.Id, "outgoing", "Runner", "Climber", null), sent);
            var incoming = await SocialAsync(a, ct);
            Assert.Equal(3, incoming.Revision);
            Assert.Null(incoming.Invite);
            Assert.Equal(new SocialContact(sent.Id, "incoming", "Climber", "Runner", null),
                Assert.Single(incoming.Contacts));
            await RejectSocialAsync(outsider, Claim(0, code), ct);
            await RejectSocialAsync(outsider, SocialAction(0, "accept", sent.Id), ct);
            await RejectSocialAsync(b, SocialAction(1, "accept", sent.Id), ct);
            await RejectSocialAsync(b, SocialAction(1, "remove", sent.Id), ct);
            await RejectSocialAsync(a, SocialAction(3, "cancel", sent.Id), ct);

            var accepted = await ApplySocialAsync(a, SocialAction(3, "accept", sent.Id), ct);
            Assert.Equal("friends", Assert.Single(accepted.Contacts).Status);
            Assert.Null(Assert.Single(accepted.Contacts).DisplayName);
            var friend = await SocialAsync(b, ct);
            Assert.Equal(2, friend.Revision);
            Assert.Equal("Alice", Assert.Single(friend.Contacts).DisplayName);
            var exposed = JsonSerializer.Serialize(friend);
            Assert.DoesNotContain(a.Id.ToString(), exposed);
            Assert.DoesNotContain("Asia/Irkutsk", exposed);
            Assert.DoesNotContain("@example.invalid", exposed);
            Assert.Empty((await SocialAsync(outsider, ct)).Contacts);
            await a.SaveAsync<Profile>("profile", new UpdateProfile("Updated", "en", "dark", "kg", "UTC"), ct);
            Assert.Equal("Updated", Assert.Single((await SocialAsync(b, ct)).Contacts).DisplayName);
            await ApplySocialAsync(a, SocialAction(4, "visibility") with { ShowName = false }, ct);
            var hidden = await SocialAsync(b, ct);
            Assert.Equal(3, hidden.Revision);
            Assert.Null(Assert.Single(hidden.Contacts).DisplayName);
            var replay = await ApplySocialAsync(b, request, ct, applied: 1);
            Assert.Equal(hidden.Revision, replay.Revision);
            Assert.Equal(hidden.Contacts, replay.Contacts);
            Assert.Null((await ApplySocialAsync(a, create, ct, applied: 2)).Invite);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FriendshipNeverPermitsKnownBodyRecordsPhotosOrTrainingSessions() =>
        WithSocialOwnersAsync(async (a, b, _, ct) =>
        {
            await BefriendAsync(a, b, ct);
            var own = await MeasurementsAsync(a, ct, RecordValue(0));
            var entry = Assert.Single(own.Entries);
            using var impersonated = await BodyRequestAsync(b, null, ct, expected: a.Id);
            Assert.Equal(HttpStatusCode.Forbidden, impersonated.StatusCode);
            Assert.Empty((await MeasurementsAsync(b, ct)).Entries);
            var remove = new BodyCommand(Guid.NewGuid(), 0, "removeEntry", entry.Id, null, null, null, null, null);
            await RejectMeasurementAsync(b, remove, ct, HttpStatusCode.NotFound, "not_found");
            var upload = PhotoTests.Squares() with { BaseRevision = own.Revision };
            var photo = Assert.Single((await SavePhotoAsync(a, upload, ct)).Photos);
            using var deniedPhoto = await PhotoRequestAsync(b, photo.Id, ct);
            Assert.Equal(HttpStatusCode.NotFound, deniedPhoto.StatusCode);
            var bench = (await a.ReadAsync(ct)).Exercises.Single(item => item.Media == "bench");
            var workout = await LogWorkoutAsync(a, bench.Id, 45, new(2025, 6, 1, 0, 0, 0, TimeSpan.Zero), ct);
            using var request = new HttpRequestMessage(HttpMethod.Get, $"/api/v1/training/{workout.Id}");
            request.Headers.Add("X-Expected-Actor", b.Id.ToString());
            using var deniedWorkout = await b.Client.SendAsync(request, ct);
            Assert.Equal(HttpStatusCode.NotFound, deniedWorkout.StatusCode);
            var json = JsonSerializer.Serialize(await SocialAsync(b, ct));
            foreach (var id in new[] { entry.Id, photo.Id, workout.Id })
                Assert.DoesNotContain(id.ToString(), json);
            await SavePhotoAsync(a, new PhotoChange(Guid.NewGuid(), 2, "delete", photo.Id, null), ct);
            Assert.Equal(entry, Assert.Single((await MeasurementsAsync(a, ct)).Entries));
        }, services => services.AddSingleton<IPhotoObjects>(new PhotoTestObjects()));

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task OnlyTheCorrectParticipantCanDeclineCancelOrRemoveAndCodesCannotResurrectLinks() =>
        WithSocialOwnersAsync(async (a, b, _, ct) =>
        {
            var first = NewInviteCode();
            await ApplySocialAsync(a, Invitation(0, first), ct);
            var claim = Claim(0, first);
            var request = Assert.Single((await ApplySocialAsync(b, claim, ct)).Contacts);
            await RejectSocialAsync(b, SocialAction(1, "decline", request.Id), ct);
            var declined = await ApplySocialAsync(a, SocialAction(2, "decline", request.Id), ct);
            Assert.Empty(declined.Contacts);
            Assert.Empty((await ApplySocialAsync(b, claim, ct, applied: 1)).Contacts);
            await RejectSocialAsync(b, Claim(2, first), ct);
            await RejectSocialAsync(a, Invitation(3, first), ct);
            var second = NewInviteCode();
            await ApplySocialAsync(b, Invitation(2, second), ct);
            var pending = Assert.Single((await ApplySocialAsync(a, Claim(3, second), ct)).Contacts);
            Assert.NotEqual(request.Id, pending.Id);
            var third = NewInviteCode();
            await ApplySocialAsync(a, Invitation(4, third), ct);
            await RejectSocialAsync(b, Claim(4, third), ct);
            await ApplySocialAsync(a, SocialAction(5, "cancel", pending.Id), ct);
            var followup = await ApplySocialAsync(b, Claim(5, third), ct);
            var renewed = Assert.Single(followup.Contacts);
            Assert.NotEqual(pending.Id, renewed.Id);
            await ApplySocialAsync(a, SocialAction(7, "accept", renewed.Id), ct);
            var removed = await ApplySocialAsync(b, SocialAction(7, "remove", renewed.Id), ct);
            Assert.Empty(removed.Contacts);
            Assert.Equal(9, (await SocialAsync(a, ct)).Revision);
            Assert.Empty((await SocialAsync(a, ct)).Contacts);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task OneCodeCanBeClaimedByOnlyOneAccountAndOptOutTouchesAllExistingFriends() =>
        WithSocialOwnersAsync(async (a, b, c, ct) =>
        {
            var code = NewInviteCode();
            var create = Invitation(0, code);
            var receipts = await Task.WhenAll(ApplySocialAsync(a, create, ct), ApplySocialAsync(a, create, ct));
            Assert.Equal(receipts[0].Invite, receipts[1].Invite);
            Assert.All(receipts, result => Assert.Equal(1, result.Revision));
            await RejectSocialAsync(a, create with { Code = NewInviteCode() }, ct,
                HttpStatusCode.Conflict, "operation_reused");
            var claims = await Task.WhenAll(SendSocialAsync(b, Claim(0, code), ct),
                SendSocialAsync(c, Claim(0, code), ct));
            using var accepted = Assert.Single(claims, response => response.StatusCode == HttpStatusCode.OK);
            using var denied = Assert.Single(claims, response => response.StatusCode == HttpStatusCode.NotFound);
            var first = (await SocialAsync(b, ct)).Contacts.Length == 1 ? b : c;
            var second = first == b ? c : b;
            var request = Assert.Single((await SocialAsync(a, ct)).Contacts);
            Assert.Empty((await SocialAsync(second, ct)).Contacts);
            await RejectSocialAsync(a, SocialAction(1, "accept", request.Id), ct,
                HttpStatusCode.Conflict, "stale_revision");
            await ApplySocialAsync(a, SocialAction(2, "accept", request.Id), ct);
            await BefriendAsync(a, second, ct);
            var state = await SocialAsync(a, ct);
            var visible = await ApplySocialAsync(a, SocialAction(state.Revision, "visibility") with
            {
                ShowName = true
            }, ct);
            foreach (var friend in new[] { first, second })
            {
                var book = await SocialAsync(friend, ct);
                Assert.Equal(3, book.Revision);
                Assert.Equal("Alice", Assert.Single(book.Contacts).DisplayName);
            }
            await ApplySocialAsync(a, SocialAction(visible.Revision, "visibility") with { ShowName = false }, ct);
            foreach (var friend in new[] { first, second })
            {
                var book = await SocialAsync(friend, ct);
                Assert.Equal(4, book.Revision);
                Assert.Null(Assert.Single(book.Contacts).DisplayName);
            }
        });

    private sealed class InviteClock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class CheckSocialStorage(string code) : SaveChangesInterceptor
    {
        public bool ObservedDigest { get; private set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            var tracker = eventData.Context!.ChangeTracker;
            foreach (var entry in tracker.Entries())
                foreach (var text in entry.CurrentValues.Properties.Select(field => entry.CurrentValues[field])
                    .OfType<string>())
                    Assert.DoesNotContain(code, text);
            foreach (var row in tracker.Entries<SocialCode>().Where(e => e.State == EntityState.Added))
                if (row.Entity.Digest.SequenceEqual(SocialRules.Digest(code))) ObservedDigest = true;
            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task InviteExpiryIsExclusiveAndCancelledOrExpiredCodesCannotBeReissued()
    {
        var clock = new InviteClock();
        var code = NewInviteCode();
        var storage = new CheckSocialStorage(code);
        return WithSocialOwnersAsync(async (a, b, _, ct) =>
        {
            var created = await ApplySocialAsync(a, Invitation(0, code), ct);
            Assert.True(storage.ObservedDigest);
            Assert.InRange((created.Invite!.ExpiresAt - clock.Now.AddHours(24)).Duration(), TimeSpan.Zero,
                TimeSpan.FromMicroseconds(1));
            clock.Now = created.Invite.ExpiresAt.AddMilliseconds(-1);
            Assert.NotNull((await SocialAsync(a, ct)).Invite);
            clock.Now = created.Invite.ExpiresAt;
            Assert.Null((await SocialAsync(a, ct)).Invite);
            await RejectSocialAsync(b, Claim(0, code), ct);
            await RejectSocialAsync(a, SocialAction(1, "cancelInvite", created.Invite.Id), ct);
            await RejectSocialAsync(a, Invitation(1, code), ct);
            var fresh = NewInviteCode();
            var replaced = await ApplySocialAsync(a, Invitation(1, fresh), ct);
            var cancelled = await ApplySocialAsync(a, SocialAction(2, "cancelInvite", replaced.Invite!.Id), ct);
            Assert.Null(cancelled.Invite);
            await RejectSocialAsync(b, Claim(0, fresh), ct);
            await RejectSocialAsync(b, Invitation(0, fresh), ct);
            Assert.Empty((await SocialAsync(a, ct)).Contacts);
        }, services =>
        {
            // Advance the invitation clock without expiring authentication for the test browser.
            services.AddScoped<ISocialService>(provider =>
                ActivatorUtilities.CreateInstance<SocialService>(provider, clock));
            services.ConfigureDbContext<SocialStore>(options => options.AddInterceptors(storage));
        });
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task SocialRejectsForgedActorUnsafeCommandsAndUnknownFieldsWithoutPersistingRequests() =>
        WithSocialOwnersAsync(async (a, b, _, ct) =>
        {
            var code = NewInviteCode();
            var invite = Invitation(0, code);
            using var csrf = await SendSocialAsync(a, invite, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var actor = await SendSocialAsync(a, invite, ct, expected: b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, actor.StatusCode);
            using var noActor = await a.Client.GetAsync(SocialPath, ct);
            Assert.Equal(HttpStatusCode.BadRequest, noActor.StatusCode);
            using var read = new HttpRequestMessage(HttpMethod.Get, SocialPath);
            read.Headers.Add("X-Expected-Actor", b.Id.ToString());
            using var mismatch = await a.Client.SendAsync(read, ct);
            Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
            var raw = JsonSerializer.Serialize(invite, JsonSerializerOptions.Web);
            foreach (var invalid in new object[]
            {
                "null", "{", raw.Replace("\"id\":null,", ""), raw.Replace("\"showName\":null,", ""),
                raw.Replace("\"baseRevision\":0", "\"baseRevision\":\"0\""),
                "{\"userId\":null," + raw[1..], "{\"action\":\"invite\"," + raw[1..],
                invite with { OperationId = Guid.Empty }, invite with { BaseRevision = -1 },
                invite with { Code = null }, invite with { Code = new string('A', 64) },
                invite with { Code = code[1..] }, invite with { Alias = " " }, invite with { Alias = "hi\n" },
                invite with { Alias = new string('x', 37) }, invite with { Id = Guid.NewGuid() },
                invite with { ShowName = false }, invite with { ProgramId = Guid.NewGuid() },
                SocialAction(0, "visibility"), SocialAction(0, "accept"), SocialAction(0, "unknown"),
                SocialAction(0, "share", Guid.NewGuid(), Guid.NewGuid(), 0),
                SocialAction(0, "import", Guid.NewGuid(), Guid.NewGuid(), 1)
            })
                await RejectSocialAsync(a, invalid, ct, HttpStatusCode.BadRequest, "invalid_request");
            await RejectSocialAsync(b, Claim(0, "invalid"), ct);
            await RejectSocialAsync(b, Claim(0, code), ct);
            Assert.Equal(0, (await SocialAsync(a, ct)).Revision);
            Assert.Equal(0, (await SocialAsync(b, ct)).Revision);
        });
}
