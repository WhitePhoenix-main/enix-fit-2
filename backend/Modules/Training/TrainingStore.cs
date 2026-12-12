using System.Text.Json;
using System.Text.Json.Serialization;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Training;

internal sealed class TrainingStore(DbContextOptions<TrainingStore> options) : DbContext(options)
{
    internal const string Schema = "training";
    public DbSet<SessionRow> Sessions => Set<SessionRow>();
    public DbSet<OperationReceipt> Operations => Set<OperationReceipt>();
    public DbSet<OwnerClock> OwnerClocks => Set<OwnerClock>();
    public DbSet<ImportReceipt> ImportReceipts => Set<ImportReceipt>();
    public DbSet<ImportSource> ImportSources => Set<ImportSource>();

    internal async Task<OwnerClock> LockAsync(Guid owner, CancellationToken token)
    {
        // Serialize even concurrent first writes by the same athlete.
        await Database.ExecuteSqlAsync($"""
            INSERT INTO training."OwnerClocks" ("OwnerId", "Sequence")
            VALUES ({owner}, 0) ON CONFLICT ("OwnerId") DO NOTHING
            """, token);
        return await OwnerClocks.FromSql($"""
            SELECT * FROM training."OwnerClocks" WHERE "OwnerId" = {owner} FOR UPDATE
            """).SingleAsync(token);
    }

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        builder.Entity<OwnerClock>().HasKey(row => row.OwnerId);
        var session = builder.Entity<SessionRow>();
        session.HasKey(row => new { row.OwnerId, row.Id });
        session.HasOne<OwnerClock>().WithMany().HasForeignKey(row => row.OwnerId);
        session.Property(row => row.Status).HasMaxLength(16);
        session.Property(row => row.Revision).IsConcurrencyToken();
        session.Property(row => row.Unit).HasMaxLength(2);
        session.Property(row => row.TimeZone).HasMaxLength(128);
        session.Property(row => row.Content).HasColumnType("jsonb");
        session.HasIndex(row => row.OwnerId).IsUnique()
            .HasFilter("\"Status\" IN ('active', 'paused')");
        session.HasIndex(row => new { row.OwnerId, row.FinishedAt });

        var receipt = builder.Entity<OperationReceipt>();
        receipt.HasKey(row => new { row.OwnerId, row.OperationId });
        receipt.HasOne<SessionRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.SessionId });
        receipt.HasIndex(row => new { row.OwnerId, row.SessionId, row.Revision }).IsUnique();
        receipt.HasIndex(row => new { row.OwnerId, row.Sequence }).IsUnique();
        receipt.Property(row => row.Action).HasMaxLength(16);

        var imports = builder.Entity<ImportReceipt>();
        imports.HasKey(row => new { row.OwnerId, row.OperationId });
        imports.HasOne<OwnerClock>().WithMany().HasForeignKey(row => row.OwnerId);
        imports.Property(row => row.Report).HasColumnType("jsonb");

        var sources = builder.Entity<ImportSource>();
        sources.HasKey(row => new { row.OwnerId, row.SourceKey });
        sources.Property(row => row.SourceKey).HasMaxLength(64);
        sources.HasOne<SessionRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.SessionId });
    }
}

internal sealed class ImportReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public required byte[] Fingerprint { get; set; }
    public required string Report { get; set; }
}

internal sealed class ImportSource
{
    public Guid OwnerId { get; set; }
    public required string SourceKey { get; set; }
    public Guid SessionId { get; set; }
}

internal sealed class OwnerClock
{
    public Guid OwnerId { get; set; }
    public long Sequence { get; set; }
}

internal sealed class OperationReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public Guid SessionId { get; set; }
    public long Sequence { get; set; }
    public required byte[] Fingerprint { get; set; }
    public int Revision { get; set; }
    public DateTimeOffset OccurredAt { get; set; }
    public DateTimeOffset AppliedAt { get; set; }
    public required string Action { get; set; }
}

internal sealed record SessionContent(WorkoutData Data, ExerciseSnapshot[] Snapshots,
    Dictionary<Guid, DateTimeOffset> CompletedSets, PlanSnapshot? Plan = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ImportSource = null);

internal sealed class SessionRow
{
    public Guid OwnerId { get; set; }
    public Guid Id { get; set; }
    public int Revision { get; set; }
    public string Status { get; set; } = "active";
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? FinishedAt { get; set; }
    public DateTimeOffset? PausedAt { get; set; }
    public long PausedMs { get; set; }
    public required string TimeZone { get; set; }
    public required string Unit { get; set; }
    public Guid? RepeatedFrom { get; set; }
    public string Content { get; set; } = "";
    public bool RequiresRecalculation { get; set; }

    public SessionContent ReadContent() =>
        JsonSerializer.Deserialize<SessionContent>(Content, JsonSerializerOptions.Web)!;

    public WorkoutSession ToSession()
    {
        var content = ReadContent();
        return new(Id, Revision, Status, StartedAt, FinishedAt, PausedAt, PausedMs,
            TimeZone, Unit, RepeatedFrom, content.Data, content.Snapshots, content.Plan, content.ImportSource);
    }
}
