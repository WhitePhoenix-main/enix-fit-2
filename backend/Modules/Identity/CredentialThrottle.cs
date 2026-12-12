using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;

namespace EnixFit.Identity;

// Bound retries even when the same normalized identifier arrives from different addresses.
internal sealed class CredentialThrottle : IDisposable
{
    private readonly PartitionedRateLimiter<string> limiter = PartitionedRateLimiter.Create<string, string>(key =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            Window = TimeSpan.FromMinutes(1),
            PermitLimit = 8
        }));

    public bool TryAcquire(string normalizedEmail)
    {
        var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalizedEmail)));
        using var lease = limiter.AttemptAcquire(key);
        return lease.IsAcquired;
    }

    public void Dispose() => limiter.Dispose();
}
