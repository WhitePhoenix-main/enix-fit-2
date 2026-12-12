using EnixFit.Billing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L02_EventSignatureSchemaAndFreshnessAreVerifiedBeforeAnyWrite() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            using var simulator = new TierSimulator(f.App.Services);
            using var foreign = new TierSimulator(f.App.Services);
            var change = TierEvent.Create(f.Owner.Id, 1, "trainer", DateTimeOffset.UtcNow);
            var signature = simulator.Sign(change);
            var old = change.IssuedAt.AddMinutes(-6);
            var future = change.IssuedAt.AddHours(1);
            foreach (var invalid in new[]
            {
                change with { Version = 2 }, change with { Tier = "admin" }, change with { EventId = Guid.Empty },
                change with { OwnerId = Guid.Empty }, change with { Sequence = 0 }, change with { Sequence = -1 },
                change with { Tier = "free" }, change with { ExpiresAt = change.IssuedAt.AddDays(2) },
                change with { ExpiresAt = null }, change with { IssuedAt = change.IssuedAt.ToOffset(TimeSpan.FromHours(2)) },
                change with { IssuedAt = old, ExpiresAt = old.AddHours(24) },
                change with { IssuedAt = future, ExpiresAt = future.AddHours(24) }
            })
                Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(invalid, simulator.Sign(invalid), ct));
            Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(change, foreign.Sign(change), ct));
            Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(change, signature[..31], ct));
            Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(change with { Tier = "pro" }, signature, ct));
            Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(change with { OwnerId = f.Peer.Id }, signature, ct));
            Assert.Equal(Delivery.Refused, await simulator.DeliverAsync(change with { Sequence = 2 }, signature, ct));
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Owner, ct));
            await using var scope = f.App.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<BillingStore>();
            Assert.False(await db.Receipts.AnyAsync(r => r.OwnerId == f.Owner.Id || r.OwnerId == f.Peer.Id, ct));
        }, realBilling: true);

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L02_ConcurrentDuplicatesAndMixedSequenceNeverGrantTwiceOrUndoDowngrade() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            using var simulator = new TierSimulator(f.App.Services);
            Task<Delivery> Deliver(TierEvent e) => simulator.DeliverAsync(e, simulator.Sign(e), ct);
            var change = TierEvent.Create(f.Owner.Id, 1, "trainer", DateTimeOffset.UtcNow.AddSeconds(-1));
            var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Deliver(change)));
            Assert.Single(results, s => s == Delivery.Applied);
            Assert.Equal(5, results.Count(s => s == Delivery.Duplicate));
            var grant = await CurrentTierAsync(f.Owner, ct);
            Assert.Equal(change.ExpiresAt, grant.ExpiresAt);
            Assert.True(grant.Trainer);
            Assert.Equal(Delivery.Refused, await Deliver(change with { OwnerId = f.Peer.Id }));
            Assert.Equal(Delivery.Refused, await Deliver(change with { Tier = "pro" }));
            Assert.Equal(Delivery.OutOfOrder, await Deliver(change with { EventId = Guid.NewGuid() }));
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Peer, ct));
            var free = TierEvent.Create(f.Owner.Id, 3, "free", DateTimeOffset.UtcNow);
            Assert.Equal(Delivery.Applied, await Deliver(free));
            Assert.Equal(Delivery.OutOfOrder, await Deliver(change with { EventId = Guid.NewGuid(), Sequence = 2 }));
            Assert.Equal(Delivery.OutOfOrder, await Deliver(change with { EventId = Guid.NewGuid(), Sequence = 4 }));
            Assert.Equal(Delivery.Duplicate, await Deliver(change));
            Assert.Equal(Entitlements.Free, await CurrentTierAsync(f.Owner, ct));
            await using var scope = f.App.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<BillingStore>();
            Assert.Equal(2, await db.Receipts.CountAsync(r => r.OwnerId == f.Owner.Id, ct));
            Assert.Equal(3, (await db.States.SingleAsync(s => s.OwnerId == f.Owner.Id, ct)).Sequence);
        }, realBilling: true);

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L02_ExclusiveExpirationIsCheckedOnEachReadWithoutRenewingTheGrant() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            await SimulateTierAsync(f.App, f.Owner.Id, "pro");
            var pro = await CurrentTierAsync(f.Owner, ct);
            var end = pro.ExpiresAt!.Value;
            await using var scope = f.App.Services.CreateAsyncScope();
            var clock = new InviteClock { Now = end.AddHours(-24).AddTicks(-1) };
            var access = ActivatorUtilities.CreateInstance<BillingAccess>(scope.ServiceProvider, clock);
            Assert.Equal(Entitlements.Free, await access.GetAsync(f.Owner.Id, ct));
            clock.Now = end.AddHours(-24);
            Assert.Equal(pro, await access.GetAsync(f.Owner.Id, ct));
            clock.Now = end.AddTicks(-1);
            Assert.Equal(pro, await access.GetAsync(f.Owner.Id, ct));
            clock.Now = end;
            Assert.Equal(Entitlements.Free, await access.GetAsync(f.Owner.Id, ct));
            clock.Now = end.AddDays(1);
            Assert.Equal(Entitlements.Free, await access.GetAsync(f.Owner.Id, ct));
        }, realBilling: true);
}
