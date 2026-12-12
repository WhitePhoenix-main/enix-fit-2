using System.Data.Common;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace EnixFit.Billing;

public interface ISimulationAccounts
{
    Task<bool> LockSyntheticAsync(DbTransaction transaction, Guid owner, CancellationToken token);
}

internal sealed record TierEvent(int Version, Guid EventId, Guid OwnerId, long Sequence, string Tier,
    DateTimeOffset IssuedAt, DateTimeOffset? ExpiresAt)
{
    internal static TierEvent Create(Guid owner, long sequence, string tier, DateTimeOffset now)
    {
        var issued = DateTimeOffset.FromUnixTimeMilliseconds(now.ToUnixTimeMilliseconds());
        return new(1, Guid.NewGuid(), owner, sequence, tier, issued, tier == "free" ? null : issued.AddHours(24));
    }

    internal bool Valid(DateTimeOffset now) =>
        Version == 1 && EventId != Guid.Empty && OwnerId != Guid.Empty && Sequence > 0 &&
        IssuedAt.Offset == TimeSpan.Zero && IssuedAt.Ticks % TimeSpan.TicksPerMillisecond == 0 &&
        IssuedAt <= now && now - IssuedAt <= TimeSpan.FromMinutes(5) &&
        (Tier == "free" && ExpiresAt == null || Tier is "pro" or "trainer" &&
            ExpiresAt is { } end && end.Offset == TimeSpan.Zero && end - IssuedAt == TimeSpan.FromHours(24));

    public override string ToString() => nameof(TierEvent);
}

internal enum Delivery { Refused, Applied, Duplicate, OutOfOrder }

// In-process only. Never registered in the web host, never takes external events or keys.
internal sealed class TierSimulator(IServiceProvider services) : IDisposable
{
    private readonly byte[] key = RandomNumberGenerator.GetBytes(32);

    internal byte[] Sign(TierEvent change) =>
        HMACSHA256.HashData(key, JsonSerializer.SerializeToUtf8Bytes(change));

    internal Task<Delivery> ChangeAsync(Guid owner, string tier, CancellationToken token) =>
        ProcessAsync(owner, tier, null, null, token);

    internal Task<Delivery> DeliverAsync(TierEvent change, byte[] signature, CancellationToken token) =>
        ProcessAsync(change.OwnerId, change.Tier, change, signature, token);

    private bool Verify(TierEvent change, byte[]? signature, DateTimeOffset now) =>
        signature is { Length: 32 } && change.Valid(now) &&
        CryptographicOperations.FixedTimeEquals(Sign(change), signature);

    private async Task<Delivery> ProcessAsync(Guid owner, string tier, TierEvent? change, byte[]? signature,
        CancellationToken token)
    {
        if (owner == Guid.Empty || tier is not ("free" or "pro" or "trainer") ||
            !BillingModule.Local(services.GetRequiredService<IHostEnvironment>(),
                services.GetRequiredService<IConfiguration>())) return Delivery.Refused;
        var clock = services.GetRequiredService<TimeProvider>();
        if (change != null && !Verify(change, signature, clock.GetUtcNow())) return Delivery.Refused;

        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BillingStore>();
        var accounts = scope.ServiceProvider.GetRequiredService<ISimulationAccounts>();
        await using var tx = await db.Database.BeginTransactionAsync(token);
        if (!await accounts.LockSyntheticAsync(tx.GetDbTransaction(), owner, token)) return Delivery.Refused;
        // The global event namespace belongs to this small local simulator. Serialize event-ID
        // collisions across owners as well as allocating per-owner sequences under the account lock.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1162758488, 15)", token);
        var state = await db.States.SingleOrDefaultAsync(s => s.OwnerId == owner, token);
        if (state?.Suspended == true) return Delivery.Refused;
        if (change == null)
        {
            change = TierEvent.Create(owner, checked((state?.Sequence ?? 0) + 1), tier, clock.GetUtcNow());
            signature = Sign(change);
        }
        if (!Verify(change, signature, clock.GetUtcNow())) return Delivery.Refused;

        var fingerprint = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(change));
        var receipt = await db.Receipts.AsNoTracking().SingleOrDefaultAsync(r => r.EventId == change.EventId, token);
        if (receipt != null)
            return receipt.OwnerId == owner && CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint)
                ? Delivery.Duplicate : Delivery.Refused;
        if (state == null)
        {
            state = new TierState { OwnerId = owner, Tier = tier };
            db.States.Add(state);
        }
        if (state.Sequence >= change.Sequence || state.IssuedAt > change.IssuedAt) return Delivery.OutOfOrder;
        state.Sequence = change.Sequence;
        state.IssuedAt = change.IssuedAt;
        state.ExpiresAt = change.ExpiresAt;
        state.Tier = tier;
        db.Receipts.Add(new SimulationReceipt
        {
            EventId = change.EventId,
            OwnerId = owner,
            Sequence = change.Sequence,
            Fingerprint = fingerprint
        });
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return Delivery.Applied;
    }

    public void Dispose() => CryptographicOperations.ZeroMemory(key);
}
