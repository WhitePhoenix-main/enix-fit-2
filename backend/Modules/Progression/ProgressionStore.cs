using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Progression;

internal sealed class ProgressionStore(DbContextOptions<ProgressionStore> options) : DbContext(options)
{
    internal const string Schema = "progression";
    public DbSet<EngineState> States => Set<EngineState>();
    public DbSet<CardRow> Cards => Set<CardRow>();
    public DbSet<EngineReceipt> Operations => Set<EngineReceipt>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var state = builder.Entity<EngineState>();
        state.HasKey(row => row.OwnerId);
        state.Property(row => row.Mode).HasMaxLength(16);
        state.Property(row => row.Revision).IsConcurrencyToken();

        var card = builder.Entity<CardRow>();
        card.HasKey(row => new { row.OwnerId, row.Id });
        card.HasOne<EngineState>().WithMany().HasForeignKey(row => row.OwnerId);
        card.Property(row => row.Decision).HasMaxLength(16);
        card.Property(row => row.AcceptedWeight).HasPrecision(8, 3);
        card.Property(row => row.Snapshot).HasColumnType("jsonb");
        card.HasIndex(row => new { row.OwnerId, row.ChangedRevision });
        card.HasIndex(row => new { row.OwnerId, row.ProgramId, row.SlotId, row.ItemId }).IsUnique()
            .HasFilter("\"Decision\" IN ('open', 'accepted')");

        var receipt = builder.Entity<EngineReceipt>();
        receipt.HasKey(row => new { row.OwnerId, row.OperationId });
        receipt.HasOne<EngineState>().WithMany().HasForeignKey(row => row.OwnerId);
    }
}

internal sealed class EngineState
{
    public Guid OwnerId { get; set; }
    public int Revision { get; set; }
    public string Mode { get; set; } = "manual";
}

internal sealed class CardRow
{
    public Guid OwnerId { get; set; }
    public Guid Id { get; set; }
    public Guid ProgramId { get; set; }
    public Guid SlotId { get; set; }
    public Guid ItemId { get; set; }
    public int? GymRevision { get; set; }
    public int ChangedRevision { get; set; }
    public string Decision { get; set; } = "open";
    public decimal? AcceptedWeight { get; set; }
    public Guid? SessionId { get; set; }
    public required string Snapshot { get; set; }

    public EngineCard Read() =>
        JsonSerializer.Deserialize<EngineCard>(Snapshot, JsonSerializerOptions.Web)! with
        {
            Decision = Decision,
            AcceptedWeight = AcceptedWeight,
            SessionId = SessionId
        };
}

internal sealed class EngineReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public int Revision { get; set; }
    public required byte[] Fingerprint { get; set; }
}
