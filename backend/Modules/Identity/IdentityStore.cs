using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Identity;

public sealed class ApplicationUser : IdentityUser<Guid>;

public sealed class IdentityStore(DbContextOptions<IdentityStore> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    internal const string Schema = "identity";

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.HasDefaultSchema(Schema);
        // The database also enforces uniqueness if concurrent registrations race.
        builder.Entity<ApplicationUser>().HasIndex(user => user.NormalizedEmail).IsUnique();
    }
}
