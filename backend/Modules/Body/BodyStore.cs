using Microsoft.EntityFrameworkCore;

namespace EnixFit.Body;

internal sealed class BodyStore(DbContextOptions<BodyStore> options) : DbContext(options)
{
    internal const string Schema = "body";
    public DbSet<BodyState> States => Set<BodyState>();
    public DbSet<BodyMetricRow> Metrics => Set<BodyMetricRow>();
    public DbSet<BodyEntryRow> Entries => Set<BodyEntryRow>();
    public DbSet<BodyGoalRow> Goals => Set<BodyGoalRow>();
    public DbSet<BodyPhotoRow> Photos => Set<BodyPhotoRow>();
    public DbSet<BodyPhotoDeleteRow> PhotoDeletes => Set<BodyPhotoDeleteRow>();
    public DbSet<BodyReceipt> Operations => Set<BodyReceipt>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var state = builder.Entity<BodyState>();
        state.HasKey(row => row.OwnerId);
        state.Property(row => row.Revision).IsConcurrencyToken();

        var metric = builder.Entity<BodyMetricRow>();
        metric.HasKey(row => new { row.OwnerId, row.Key });
        metric.HasOne<BodyState>().WithMany().HasForeignKey(row => row.OwnerId);
        metric.Property(row => row.Key).HasMaxLength(36);
        metric.Property(row => row.Name).HasMaxLength(48);
        metric.Property(row => row.NormalizedName).HasMaxLength(48);
        metric.HasIndex(row => new { row.OwnerId, row.NormalizedName }).IsUnique();

        var entry = builder.Entity<BodyEntryRow>();
        entry.HasKey(row => new { row.OwnerId, row.Id });
        entry.HasOne<BodyMetricRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.Metric });
        entry.Property(row => row.Metric).HasMaxLength(36);
        entry.Property(row => row.Value).HasPrecision(7, 3);
        entry.Property(row => row.Unit).HasMaxLength(7);
        entry.HasIndex(row => new { row.OwnerId, row.Metric, row.Date }).IsUnique();

        var goal = builder.Entity<BodyGoalRow>();
        goal.HasKey(row => new { row.OwnerId, row.Metric });
        goal.HasOne<BodyMetricRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.Metric });
        goal.Property(row => row.Metric).HasMaxLength(36);
        goal.Property(row => row.Value).HasPrecision(7, 3);
        goal.Property(row => row.Unit).HasMaxLength(7);

        var photo = builder.Entity<BodyPhotoRow>();
        photo.HasKey(row => new { row.OwnerId, row.Id });
        photo.HasOne<BodyState>().WithMany().HasForeignKey(row => row.OwnerId);
        photo.Property(row => row.ObjectKey).HasMaxLength(512);
        photo.HasIndex(row => row.ObjectKey).IsUnique();

        // A cleanup obligation must survive deletion of the linked metadata.
        var cleanup = builder.Entity<BodyPhotoDeleteRow>();
        cleanup.HasKey(row => new { row.OwnerId, row.PhotoId });
        cleanup.Property(row => row.ObjectKey).HasMaxLength(512);
        cleanup.HasIndex(row => row.DueAt);

        var receipt = builder.Entity<BodyReceipt>();
        receipt.HasKey(row => new { row.OwnerId, row.OperationId });
        receipt.HasOne<BodyState>().WithMany().HasForeignKey(row => row.OwnerId);
        receipt.HasIndex(row => new { row.OwnerId, row.Revision }).IsUnique();
    }
}

internal sealed class BodyState
{
    public Guid OwnerId { get; set; }
    public int Revision { get; set; }
}

internal sealed class BodyMetricRow
{
    public Guid OwnerId { get; set; }
    public required string Key { get; set; }
    // Built-in metrics have stable keys and receive localized labels on the client.
    public string? Name { get; set; }
    public string? NormalizedName { get; set; }
}

internal sealed class BodyEntryRow
{
    public Guid OwnerId { get; set; }
    public Guid Id { get; set; }
    public required string Metric { get; set; }
    public DateOnly Date { get; set; }
    public decimal Value { get; set; }
    public required string Unit { get; set; }
}

internal sealed class BodyGoalRow
{
    public Guid OwnerId { get; set; }
    public required string Metric { get; set; }
    public decimal Value { get; set; }
    public required string Unit { get; set; }
}

internal sealed class BodyPhotoRow
{
    public Guid OwnerId { get; set; }
    public Guid Id { get; set; }
    public DateOnly Date { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public required string ObjectKey { get; set; }
}

internal sealed class BodyPhotoDeleteRow
{
    public Guid OwnerId { get; set; }
    public Guid PhotoId { get; set; }
    public required string ObjectKey { get; set; }
    public DateTimeOffset DueAt { get; set; }
}

internal sealed class BodyReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public int Revision { get; set; }
    public required byte[] Fingerprint { get; set; }
}
