using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Billing;
using EnixFit.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task SimulateTierAsync(ApiFactory factory, Guid owner, string tier)
    {
        using var simulator = new TierSimulator(factory.Services);
        Assert.Equal(Delivery.Applied, await simulator.ChangeAsync(owner, tier, TestContext.Current.CancellationToken));
    }

    private static async Task<Entitlements> CurrentTierAsync(LibraryOwner actor, CancellationToken token)
    {
        using var read = await actor.Client.GetAsync("/api/v1/profile", token);
        Assert.True(read.Headers.CacheControl?.NoStore);
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        var profile = (await read.Content.ReadFromJsonAsync<Profile>(token))!;
        Assert.Equal(actor.Id, profile.Id);
        return Assert.IsType<Entitlements>(profile.Entitlements);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01_AccessIsFreshScopedToTheActorAndCannotBeSetByProfileOrCookie() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var actor = f.Owner;
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(actor, ct));
            await actor.RejectAsync("profile", new
            {
                displayName = "Test",
                locale = "ru",
                theme = "dark",
                unit = "kg",
                timeZone = "UTC",
                entitlements = new { tier = "trainer", trainer = true, pro = true }
            }, HttpStatusCode.BadRequest, ct);
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(actor, ct));
            await SimulateTierAsync(f.App, actor.Id, "trainer");
            var trainer = await CurrentTierAsync(actor, ct);
            Assert.Equal(new Entitlements("trainer", true, true, trainer.ExpiresAt), trainer);
            Assert.NotNull(trainer.ExpiresAt);
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Peer, ct));
            var saved = await actor.SaveAsync<Profile>("profile",
                new UpdateProfile("Test", "en", "dark", "kg", "UTC"), ct);
            Assert.Equal(trainer, saved.Entitlements);
            using var other = Browser(f.App);
            using var login = await SendAsync(other, "auth/login", (await CsrfAsync(other, ct)).Token, f.Credentials, ct);
            Assert.Equal(trainer, (await login.Content.ReadFromJsonAsync<Profile>(ct))!.Entitlements);
            using var archive = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.OK, archive.StatusCode);
            using var zip = new ZipArchive(await archive.Content.ReadAsStreamAsync(ct), ZipArchiveMode.Read);
            var profile = await EntryTextAsync(zip, "profile.json", ct);
            Assert.Equal(trainer, JsonSerializer.Deserialize<Profile>(profile, JsonSerializerOptions.Web)!.Entitlements);
            Assert.DoesNotContain("fingerprint", profile, StringComparison.OrdinalIgnoreCase);
            await SimulateTierAsync(f.App, actor.Id, "pro");
            var pro = await CurrentTierAsync(actor, ct);
            Assert.Equal(new Entitlements("pro", true, false, pro.ExpiresAt), pro);
            Assert.Equal(pro, (await other.GetFromJsonAsync<Profile>("/api/v1/profile", ct))!.Entitlements);
            await SimulateTierAsync(f.App, actor.Id, "free");
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(actor, ct));
            Assert.Equal(Entitlements.Free, (await other.GetFromJsonAsync<Profile>("/api/v1/profile", ct))!.Entitlements);
        }, realBilling: true);

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01_DeletionSuspendsTierAndPurgeRemovesSimulationReceipts() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var id = f.Owner.Id;
            await SimulateTierAsync(f.App, id, "trainer");
            var trainer = await CurrentTierAsync(f.Owner, ct);
            await using var scope = f.App.Services.CreateAsyncScope();
            var access = scope.ServiceProvider.GetRequiredService<IEntitlements>();
            var db = scope.ServiceProvider.GetRequiredService<BillingStore>();
            await f.DeleteAsync(ct);
            Assert.Equal(Entitlements.Free, await access.GetAsync(id, ct));
            using var simulator = new TierSimulator(f.App.Services);
            Assert.Equal(Delivery.Refused, await simulator.ChangeAsync(id, "pro", ct));
            using var guest = Browser(f.App);
            using var cancel = await SendAsync(guest, "auth/cancel-deletion", (await CsrfAsync(guest, ct)).Token,
                f.Credentials, ct);
            Assert.Equal(HttpStatusCode.NoContent, cancel.StatusCode);
            Assert.Equal(trainer, await access.GetAsync(id, ct));
            using var login = await SendAsync(guest, "auth/login", (await CsrfAsync(guest, ct)).Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            var actor = new LibraryOwner(guest, id, (await CsrfAsync(guest, ct)).Token);
            using var deleting = await PersonalAsync(actor, "deletion",
                new DeletionRequest { Password = f.Credentials.Password, Confirm = true }, ct);
            f.Clock.Now = (await deleting.Content.ReadFromJsonAsync<DeletionStatus>(ct))!.DeleteAt;
            Assert.True(await db.Receipts.AnyAsync(r => r.OwnerId == id, ct));
            Assert.True(await f.PurgeAsync(ct));
            Assert.False(await db.States.AnyAsync(s => s.OwnerId == id, ct));
            Assert.False(await db.Receipts.AnyAsync(r => r.OwnerId == id, ct));
            Assert.Equal(Delivery.Refused, await simulator.ChangeAsync(id, "trainer", ct));
        }, realBilling: true);
}
