using Microsoft.EntityFrameworkCore;

namespace EnixFit.Social;

internal sealed class SocialStore(DbContextOptions<SocialStore> options) : DbContext(options)
{
    internal const string Schema = "social";
    public DbSet<SocialState> States => Set<SocialState>();
    public DbSet<SocialCode> Invites => Set<SocialCode>();
    public DbSet<SocialLink> Contacts => Set<SocialLink>();
    public DbSet<SocialGrant> Grants => Set<SocialGrant>();
    public DbSet<SocialReceipt> Operations => Set<SocialReceipt>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var state = builder.Entity<SocialState>();
        state.HasKey(row => row.OwnerId);
        state.Property(row => row.Revision).IsConcurrencyToken();

        var code = builder.Entity<SocialCode>();
        code.HasKey(row => row.Id);
        code.HasOne<SocialState>().WithMany().HasForeignKey(row => row.OwnerId);
        code.Property(row => row.Alias).HasMaxLength(36);
        code.HasIndex(row => row.Digest).IsUnique();
        code.HasIndex(row => row.OwnerId).IsUnique().HasFilter("\"Alias\" IS NOT NULL");

        var contact = builder.Entity<SocialLink>();
        contact.HasKey(row => row.Id);
        contact.HasOne<SocialState>().WithMany().HasForeignKey(row => row.FirstId);
        contact.HasOne<SocialState>().WithMany().HasForeignKey(row => row.SecondId);
        contact.HasIndex(row => new { row.FirstId, row.SecondId }).IsUnique();
        contact.ToTable(table => table.HasCheckConstraint("CK_OrderedPair", "\"FirstId\" < \"SecondId\""));
        contact.Property(row => row.FirstAlias).HasMaxLength(36);
        contact.Property(row => row.SecondAlias).HasMaxLength(36);

        var grant = builder.Entity<SocialGrant>();
        grant.HasKey(row => row.Id);
        grant.HasOne<SocialLink>().WithMany().HasForeignKey(row => row.ContactId);
        grant.HasIndex(row => new { row.ContactId, row.SenderId, row.ProgramId, row.Version }).IsUnique();
        grant.Property(row => row.Name).HasMaxLength(64);
        grant.Property(row => row.Snapshot).HasColumnType("jsonb");

        var receipt = builder.Entity<SocialReceipt>();
        receipt.HasKey(row => new { row.OwnerId, row.OperationId });
        receipt.HasOne<SocialState>().WithMany().HasForeignKey(row => row.OwnerId);
        receipt.HasIndex(row => new { row.OwnerId, row.Revision }).IsUnique();
    }
}

internal sealed class SocialState
{
    public Guid OwnerId { get; set; }
    public bool Suspended { get; set; }
    public int Revision { get; set; }
    public bool ShowName { get; set; }
}

internal sealed class SocialCode
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required byte[] Digest { get; set; }
    public string? Alias { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

internal sealed class SocialLink
{
    public Guid Id { get; set; }
    public Guid FirstId { get; set; }
    public Guid SecondId { get; set; }
    public bool FirstInvited { get; set; }
    public required string FirstAlias { get; set; }
    public required string SecondAlias { get; set; }
    public bool Accepted { get; set; }

    public Guid Other(Guid owner) => owner == FirstId ? SecondId : FirstId;

    public string Status(Guid owner) =>
        Accepted ? "friends" : (owner == FirstId) == FirstInvited ? "incoming" : "outgoing";
}

internal sealed class SocialReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public int Revision { get; set; }
    public required byte[] Fingerprint { get; set; }
}
