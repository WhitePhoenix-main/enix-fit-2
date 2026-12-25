using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Coaching;

internal sealed class CoachingStore(DbContextOptions<CoachingStore> options) : DbContext(options)
{
    internal const string Schema = "coaching";
    public DbSet<CoachState> States => Set<CoachState>();
    public DbSet<CoachCode> Invites => Set<CoachCode>();
    public DbSet<CoachingLink> Links => Set<CoachingLink>();
    public DbSet<AssignmentRow> Assignments => Set<AssignmentRow>();
    public DbSet<ProposalRow> Proposals => Set<ProposalRow>();
    public DbSet<MessageRow> Messages => Set<MessageRow>();
    public DbSet<NoticeRow> Notices => Set<NoticeRow>();
    public DbSet<CoachReceipt> Operations => Set<CoachReceipt>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var state = builder.Entity<CoachState>();
        state.HasKey(x => x.OwnerId);
        state.Property(x => x.Revision).IsConcurrencyToken();

        var code = builder.Entity<CoachCode>();
        code.HasOne<CoachState>().WithMany().HasForeignKey(x => x.OwnerId);
        code.HasIndex(x => x.Digest).IsUnique();
        code.HasIndex(x => x.OwnerId).IsUnique().HasFilter("\"Alias\" IS NOT NULL");
        code.Property(x => x.Alias).HasMaxLength(36);

        var link = builder.Entity<CoachingLink>();
        link.HasOne<CoachState>().WithMany().HasForeignKey(x => x.FirstId);
        link.HasOne<CoachState>().WithMany().HasForeignKey(x => x.SecondId);
        link.HasIndex(x => new { x.FirstId, x.SecondId }).IsUnique();
        link.ToTable(table =>
        {
            table.HasCheckConstraint("CK_SetDetailsRequiresConsent", "NOT \"SetDetails\" OR (\"Accepted\" AND \"Results\")");
            table.HasCheckConstraint("CK_OrderedPair", "\"FirstId\" < \"SecondId\"");
            table.HasCheckConstraint("CK_FeedbackRequiresResults", "NOT \"Feedback\" OR \"Results\"");
        });
        link.Property(x => x.SetDetails).HasDefaultValue(false);
        link.Property(x => x.CoachAlias).HasMaxLength(36);
        link.Property(x => x.ClientAlias).HasMaxLength(36);

        var assignment = builder.Entity<AssignmentRow>();
        assignment.HasOne<CoachingLink>().WithMany().HasForeignKey(x => x.LinkId);
        assignment.HasIndex(x => new { x.LinkId, x.ProgramId, x.Version }).IsUnique();
        assignment.HasIndex(x => x.CopyId).IsUnique();
        assignment.Property(x => x.Snapshot).HasColumnType("jsonb");
        assignment.ToTable(t => t.HasCheckConstraint("CK_Taken",
            "(\"CopyId\" IS NULL AND \"ManagedVersion\" = 0) OR (\"CopyId\" IS NOT NULL AND \"ManagedVersion\" > 0)"));

        var proposal = builder.Entity<ProposalRow>();
        proposal.HasOne<AssignmentRow>().WithMany().HasForeignKey(x => x.AssignmentId);
        proposal.HasIndex(x => x.AssignmentId).IsUnique();
        proposal.Property(x => x.Payload).HasColumnType("jsonb");

        var message = builder.Entity<MessageRow>();
        message.HasOne<CoachingLink>().WithMany().HasForeignKey(x => x.LinkId);
        message.HasIndex(x => new { x.LinkId, x.WorkoutId, x.At });
        message.Property(x => x.Text).HasMaxLength(700);

        var notice = builder.Entity<NoticeRow>();
        notice.HasOne<CoachingLink>().WithMany().HasForeignKey(x => x.LinkId);
        notice.HasIndex(x => new { x.RecipientId, x.At });
        notice.Property(x => x.Kind).HasMaxLength(16);

        var receipt = builder.Entity<CoachReceipt>();
        receipt.HasKey(x => new { x.OwnerId, x.OperationId });
        receipt.HasOne<CoachState>().WithMany().HasForeignKey(x => x.OwnerId);
        receipt.HasIndex(x => new { x.OwnerId, x.Revision }).IsUnique();
        receipt.Property(x => x.Action).HasMaxLength(16);
    }
}

internal sealed class CoachState
{
    public Guid OwnerId { get; set; }
    public bool Suspended { get; set; }
    public int Revision { get; set; }
}

internal sealed class CoachCode
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required byte[] Digest { get; set; }
    public string? Alias { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

internal sealed class CoachingLink
{
    public Guid Id { get; set; }
    public Guid FirstId { get; set; }
    public Guid SecondId { get; set; }
    public bool FirstCoaches { get; set; }
    public required string CoachAlias { get; set; }
    public required string ClientAlias { get; set; }
    public bool Accepted { get; set; }
    public bool Results { get; set; }
    public bool Feedback { get; set; }
    public bool SetDetails { get; set; }

    public Guid CoachId => FirstCoaches ? FirstId : SecondId;
    public Guid ClientId => FirstCoaches ? SecondId : FirstId;
    public Guid Other(Guid viewer) => viewer == CoachId ? ClientId : CoachId;

    public CoachLink View(Guid viewer) => new(Id, viewer == CoachId,
        viewer == CoachId ? ClientAlias : CoachAlias, viewer == CoachId ? CoachAlias : ClientAlias,
        Accepted ? "active" : "pending", Results, Feedback) { SetDetails = SetDetails };
}

internal sealed class AssignmentRow
{
    public Guid Id { get; set; }
    public Guid LinkId { get; set; }
    public Guid ProgramId { get; set; }
    public int Version { get; set; }
    public required string Snapshot { get; set; }
    public Guid? CopyId { get; set; }
    public int ManagedVersion { get; set; }

    public CoachPlanScope Scope() => new(Id, CopyId!.Value, ManagedVersion);
}

internal sealed class ProposalRow
{
    public Guid Id { get; set; }
    public Guid AssignmentId { get; set; }
    public required string Payload { get; set; }
}

internal sealed class MessageRow
{
    public Guid Id { get; set; }
    public Guid LinkId { get; set; }
    public Guid WorkoutId { get; set; }
    public bool ByCoach { get; set; }
    public required string Text { get; set; }
    public DateTimeOffset At { get; set; }
}

internal sealed class NoticeRow
{
    public Guid Id { get; set; }
    public Guid LinkId { get; set; }
    public Guid RecipientId { get; set; }
    public required string Kind { get; set; }
    public DateTimeOffset At { get; set; }
    public bool Seen { get; set; }
    public Guid? ProposalId { get; set; }
}

internal sealed class CoachReceipt
{
    public Guid OwnerId { get; set; }
    public Guid OperationId { get; set; }
    public Guid? LinkId { get; set; }
    public required string Action { get; set; }
    public DateTimeOffset At { get; set; }
    public int Revision { get; set; }
    public required byte[] Fingerprint { get; set; }
}
