using System.Net;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    public static bool HasTestDatabase =>
        !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES"));

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public async Task MigrationsAreRepeatableAndIdentityPersistsOnlyUniqueEmails()
    {
        var token = TestContext.Current.CancellationToken;
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES"));
        Assert.EndsWith("_test", connection.Database, StringComparison.Ordinal);
        await using var app = new ApiFactory(connection.ConnectionString);
        using var client = app.CreateClient();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        Assert.Equal(connection.Database, db.Database.GetDbConnection().Database);
        if ((await db.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }

        await app.Services.MigrateIdentityAsync(token);
        await app.Services.MigrateIdentityAsync(token);
        await app.Services.MigrateBillingAsync(token);
        await app.Services.MigrateBillingAsync(token);
        Assert.Empty(await scope.ServiceProvider.GetRequiredService<BillingStore>().Database.GetPendingMigrationsAsync(token));
        var exercises = scope.ServiceProvider.GetRequiredService<ExerciseStore>();
        if ((await exercises.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateExercisesAsync(token);
        await app.Services.MigrateExercisesAsync(token);
        var programs = scope.ServiceProvider.GetRequiredService<ProgramStore>();
        if ((await programs.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateProgramsAsync(token);
        await app.Services.MigrateProgramsAsync(token);
        Assert.Empty(await programs.Database.GetPendingMigrationsAsync(token));
        var training = scope.ServiceProvider.GetRequiredService<TrainingStore>();
        if ((await training.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateTrainingAsync(token);
        await app.Services.MigrateTrainingAsync(token);
        var progression = scope.ServiceProvider.GetRequiredService<ProgressionStore>();
        if ((await progression.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateProgressionAsync(token);
        await app.Services.MigrateProgressionAsync(token);
        var body = scope.ServiceProvider.GetRequiredService<BodyStore>();
        if ((await body.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateBodyAsync(token);
        await app.Services.MigrateBodyAsync(token);
        var social = scope.ServiceProvider.GetRequiredService<SocialStore>();
        if ((await social.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateSocialAsync(token);
        await app.Services.MigrateSocialAsync(token);
        Assert.Empty(await social.Database.GetPendingMigrationsAsync(token));
        var coaching = scope.ServiceProvider.GetRequiredService<CoachingStore>();
        if ((await coaching.Database.GetPendingMigrationsAsync(token)).Any())
        {
            using var pending = await client.GetAsync("/api/health/ready", token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, pending.StatusCode);
        }
        await app.Services.MigrateCoachingAsync(token);
        await app.Services.MigrateCoachingAsync(token);
        Assert.Empty(await coaching.Database.GetPendingMigrationsAsync(token));
        Assert.Empty(await body.Database.GetPendingMigrationsAsync(token));
        Assert.Empty(await progression.Database.GetPendingMigrationsAsync(token));
        Assert.Empty(await training.Database.GetPendingMigrationsAsync(token));
        Assert.Empty(await exercises.Database.GetPendingMigrationsAsync(token));
        Assert.Empty(await db.Database.GetPendingMigrationsAsync(token));
        Assert.Equal("""{"status":"healthy"}""", await client.GetStringAsync("/api/health/ready", token));

        // Never truncate the database. Transaction disposal rolls back the test account.
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var name = Guid.NewGuid().ToString("N");
        var email = $"{name}@example.invalid";
        var user = new ApplicationUser { UserName = name, Email = email };
        Assert.True((await manager.CreateAsync(user)).Succeeded);
        db.ChangeTracker.Clear();
        var loaded = await manager.FindByEmailAsync(email.ToUpperInvariant());
        Assert.Equal(user.Id, loaded?.Id);

        var duplicate = await manager.CreateAsync(new ApplicationUser
        {
            UserName = name + "2",
            Email = email.ToUpperInvariant()
        });
        Assert.Contains(duplicate.Errors, error => error.Code == "DuplicateEmail");
    }
}
