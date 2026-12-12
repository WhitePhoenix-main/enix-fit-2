namespace EnixFit.Billing;

public interface IEntitlements
{
    Task<Entitlements> GetAsync(Guid owner, CancellationToken token);
}

public sealed record Entitlements(string Tier, bool Pro, bool Trainer, DateTimeOffset? ExpiresAt)
{
    internal static readonly Entitlements Free = new("free", false, false, null);
}
