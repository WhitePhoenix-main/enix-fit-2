using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Identity;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public UserProfile? Profile { get; set; }
    public DateTimeOffset? DeleteAt { get; set; }
}

public sealed class UserProfile
{
    public Guid UserId { get; set; }
    public string DisplayName { get; set; } = "";
    public string Locale { get; set; } = "ru";
    public string Theme { get; set; } = "dark";
    public string Unit { get; set; } = "kg";
    public string TimeZone { get; set; } = "UTC";
    public bool Onboarded { get; set; }
    public int Revision { get; set; }
}

public sealed class UserSession
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset SignedInAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

public sealed class IdentityStore(DbContextOptions<IdentityStore> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    internal const string Schema = "identity";
    public DbSet<UserProfile> Profiles => Set<UserProfile>();
    public DbSet<UserSession> Sessions => Set<UserSession>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.HasDefaultSchema(Schema);
        // The database also enforces uniqueness if concurrent registrations race.
        builder.Entity<ApplicationUser>().HasIndex(user => user.NormalizedEmail).IsUnique();
        builder.Entity<ApplicationUser>().HasIndex(user => user.DeleteAt).HasFilter("\"DeleteAt\" IS NOT NULL");

        var profile = builder.Entity<UserProfile>();
        profile.HasKey(row => row.UserId);
        profile.HasOne<ApplicationUser>().WithOne(user => user.Profile)
            .HasForeignKey<UserProfile>(row => row.UserId).OnDelete(DeleteBehavior.Cascade);
        profile.Property(row => row.DisplayName).HasMaxLength(64);
        profile.Property(row => row.Locale).HasMaxLength(2);
        profile.Property(row => row.Theme).HasMaxLength(5);
        profile.Property(row => row.Unit).HasMaxLength(2);
        profile.Property(row => row.TimeZone).HasMaxLength(128);
        profile.Property(row => row.Revision).IsConcurrencyToken();

        var session = builder.Entity<UserSession>();
        session.HasOne<ApplicationUser>().WithMany()
            .HasForeignKey(row => row.UserId).OnDelete(DeleteBehavior.Cascade);
        session.HasIndex(row => new { row.UserId, row.ExpiresAt });
    }
}
