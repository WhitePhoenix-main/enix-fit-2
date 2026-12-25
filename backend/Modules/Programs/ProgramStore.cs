using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Programs;

internal sealed class ProgramStore(DbContextOptions<ProgramStore> options) : DbContext(options)
{
    internal const string Schema = "programs";
    public DbSet<ProgramRow> Programs => Set<ProgramRow>();
    public DbSet<ProgramVersion> Versions => Set<ProgramVersion>();
    public DbSet<ProgramCycle> Cycles => Set<ProgramCycle>();
    public DbSet<ProgramReceipt> Operations => Set<ProgramReceipt>();
    public DbSet<PrimaryProgramRow> PrimaryPrograms => Set<PrimaryProgramRow>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var root = builder.Entity<ProgramRow>();
        root.HasKey(row => new { row.OwnerId, row.Id });
        root.Property(row => row.Revision).IsConcurrencyToken();
        root.Property(row => row.Slots).HasColumnType("jsonb");

        var version = builder.Entity<ProgramVersion>();
        version.HasKey(row => new { row.OwnerId, row.ProgramId, row.Number });
        version.HasOne<ProgramRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.ProgramId });
        version.Property(row => row.Plan).HasColumnType("jsonb");

        var cycle = builder.Entity<ProgramCycle>();
        cycle.HasKey(row => new { row.OwnerId, row.ProgramId, row.FirstOrdinal });
        cycle.HasOne<ProgramRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.ProgramId });
        cycle.Property(row => row.Slots).HasColumnType("jsonb");

        var receipt = builder.Entity<ProgramReceipt>();
        receipt.HasKey(row => new { row.OwnerId, row.OperationId });
        receipt.HasOne<ProgramRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.ProgramId });

        var primary = builder.Entity<PrimaryProgramRow>();
        primary.HasKey(row => row.OwnerId);
        primary.HasOne<ProgramRow>().WithMany().HasForeignKey(row => new { row.OwnerId, row.ProgramId });
        primary.Property(row => row.Revision).IsConcurrencyToken();
        primary.ToTable(table => table.HasCheckConstraint("CK_PrimaryRevision", "\"Revision\" > 0"));
    }

    // Both program edits and workout transitions hold this transaction-scoped
    // lock. It also serializes concurrent creates with the same operation id.
    internal Task LockAsync(Guid owner, CancellationToken token) =>
        Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({owner.ToString()}, 7))", token);

    internal IQueryable<CurrentProgram> Current(Guid owner) =>
        from row in Programs
        join version in Versions on new { row.OwnerId, ProgramId = row.Id, Number = row.Version }
            equals new { version.OwnerId, version.ProgramId, version.Number }
        where row.OwnerId == owner
        select new CurrentProgram { Row = row, Version = version };
}

internal sealed class CurrentProgram
{
    public required ProgramRow Row { get; init; }
    public required ProgramVersion Version { get; init; }
}

internal sealed class ProgramRow
{
    // A personal publication during an active workout must survive until discard.
    // Keep this marker local to storage and out of the web and offline contracts.
    private static readonly JsonSerializerOptions Storage = new(JsonSerializerDefaults.Web)
    {
        TypeInfoResolver = new DefaultJsonTypeInfoResolver().WithAddedModifier(info =>
        {
            if (info.Type != typeof(PlanSlot)) return;
            var flag = info.CreateJsonPropertyInfo(typeof(bool), "resetCoachOnDiscard");
            flag.Get = slot => ((PlanSlot)slot).ResetCoachOnDiscard;
            flag.Set = (slot, value) => ((PlanSlot)slot).ResetCoachOnDiscard = value is true;
            flag.ShouldSerialize = (_, value) => value is true;
            info.Properties.Add(flag);
        })
    };

    public Guid OwnerId { get; set; }
    public Guid Id { get; set; }
    public int Revision { get; set; }
    public int Version { get; set; }
    public string Slots { get; set; } = "[]";
    public PlanSlot[] ReadSlots() => JsonSerializer.Deserialize<PlanSlot[]>(Slots, Storage)!;
    public void WriteSlots(PlanSlot[] slots) => Slots = JsonSerializer.Serialize(slots, Storage);
}

internal sealed class ProgramVersion
{
    public Guid OwnerId { get; set; }
    public Guid ProgramId { get; set; }
    public int Number { get; set; }
    public required string Plan { get; set; }
    public ProgramPlan ReadPlan() => JsonSerializer.Deserialize<ProgramPlan>(Plan, JsonSerializerOptions.Web)!;
}

internal sealed class ProgramCycle
{
    public Guid OwnerId { get; set; }
    public Guid ProgramId { get; set; }
    public int FirstOrdinal { get; set; }
    public int Version { get; set; }
    public required string Slots { get; set; }
}

internal sealed class ProgramReceipt
{
    public Guid OwnerId { get; set; }
    public Guid ProgramId { get; set; }
    public Guid OperationId { get; set; }
    public int Revision { get; set; }
    public required byte[] Fingerprint { get; set; }
}

internal sealed class PrimaryProgramRow
{
    public Guid OwnerId { get; set; }
    // Keep the last owned reference after clearing the pin so account deletion still cascades
    // and an old device cannot reuse the initial revision of the preference.
    public Guid ProgramId { get; set; }
    public bool IsPinned { get; set; }
    public int Revision { get; set; }
    public Guid? SelectedId => IsPinned ? ProgramId : null;
}
