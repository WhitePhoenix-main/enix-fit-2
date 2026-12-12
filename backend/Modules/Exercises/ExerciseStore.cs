using Microsoft.EntityFrameworkCore;

namespace EnixFit.Exercises;

internal sealed class ExerciseStore(DbContextOptions<ExerciseStore> options) : DbContext(options)
{
    internal const string Schema = "exercises";
    public DbSet<CustomExercise> CustomExercises => Set<CustomExercise>();
    public DbSet<NoteRow> Notes => Set<NoteRow>();
    public DbSet<GymProfile> Gyms => Set<GymProfile>();
    public DbSet<GymEquipment> GymItems => Set<GymEquipment>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasDefaultSchema(Schema);
        var exercise = builder.Entity<CustomExercise>();
        exercise.HasIndex(row => row.OwnerId);
        exercise.Property(row => row.Name).HasMaxLength(100);
        exercise.Property(row => row.Muscle).HasMaxLength(32);
        exercise.Property(row => row.Equipment).HasMaxLength(32);
        exercise.Property(row => row.Movement).HasMaxLength(32);
        exercise.Property(row => row.Load).HasMaxLength(32);
        exercise.Property(row => row.Instructions).HasMaxLength(1200);

        var note = builder.Entity<NoteRow>();
        note.HasKey(row => new { row.OwnerId, row.ExerciseId });
        note.Property(row => row.Text).HasMaxLength(2000);

        var gym = builder.Entity<GymProfile>();
        gym.HasIndex(row => row.OwnerId);
        gym.Property(row => row.Name).HasMaxLength(80);
        gym.Property(row => row.Revision).IsConcurrencyToken();
        gym.HasMany(row => row.Items).WithOne()
            .HasForeignKey(item => item.GymId).OnDelete(DeleteBehavior.Cascade);

        var item = builder.Entity<GymEquipment>();
        item.HasKey(row => new { row.GymId, row.Equipment });
        item.Property(row => row.Equipment).HasMaxLength(32);
        item.Property(row => row.Unit).HasMaxLength(2);
        item.Property(row => row.Weights).HasColumnType("numeric(8,3)[]");
    }
}

internal sealed class CustomExercise
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Name { get; set; }
    public required string Muscle { get; set; }
    public required string Equipment { get; set; }
    public required string Movement { get; set; }
    public required string Load { get; set; }
    public required string Instructions { get; set; }
}

internal sealed class NoteRow
{
    public Guid OwnerId { get; set; }
    public Guid ExerciseId { get; set; }
    public required string Text { get; set; }
}

internal sealed class GymProfile
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public string Name { get; set; } = "";
    public List<GymEquipment> Items { get; set; } = [];
    public int Revision { get; set; }
}

internal sealed class GymEquipment
{
    public Guid GymId { get; set; }
    public required string Equipment { get; set; }
    public int Position { get; set; }
    public string Unit { get; set; } = "";
    public decimal[] Weights { get; set; } = [];
}
