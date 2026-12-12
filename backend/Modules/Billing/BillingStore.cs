using Microsoft.EntityFrameworkCore;

namespace EnixFit.Billing;

internal sealed class BillingStore(DbContextOptions<BillingStore> options) : DbContext(options)
{
    internal const string Schema = "billing";
    public DbSet<TierState> States => Set<TierState>();
    public DbSet<SimulationReceipt> Receipts => Set<SimulationReceipt>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var state = builder.Entity<TierState>();
        state.HasKey(s => s.OwnerId);
        state.Property(s => s.Tier).HasMaxLength(7);
        state.Property(s => s.Sequence).IsConcurrencyToken();
        state.ToTable(table => table.HasCheckConstraint("CK_SimulationScope",
            """
            "Sequence" > 0 AND (("Tier" = 'free' AND "ExpiresAt" IS NULL)
            OR ("Tier" IN ('pro', 'trainer') AND "ExpiresAt" IS NOT NULL
            AND "ExpiresAt" = "IssuedAt" + interval '24 hours'))
            """.ReplaceLineEndings("\n")));

        var receipt = builder.Entity<SimulationReceipt>();
        receipt.HasKey(r => r.EventId);
        receipt.HasOne<TierState>().WithMany().HasForeignKey(r => r.OwnerId);
        receipt.HasIndex(r => new { r.OwnerId, r.Sequence }).IsUnique();
    }
}

internal sealed class TierState
{
    public Guid OwnerId { get; set; }
    public long Sequence { get; set; }
    public required string Tier { get; set; }
    public DateTimeOffset IssuedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public bool Suspended { get; set; }
}

internal sealed class SimulationReceipt
{
    public Guid EventId { get; set; }
    public Guid OwnerId { get; set; }
    public long Sequence { get; set; }
    public required byte[] Fingerprint { get; set; }
}
