using System.Net;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("billingHistory")]
    [InlineData("billingStates")]
    [InlineData("billingReceipts")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenBillingStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<BillingStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("history")]
    [InlineData("custom")]
    [InlineData("notes")]
    [InlineData("gyms")]
    [InlineData("items")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenExerciseStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<ExerciseStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("trainingHistory")]
    [InlineData("sessions")]
    [InlineData("operations")]
    [InlineData("clocks")]
    [InlineData("importReceipts")]
    [InlineData("importSources")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenTrainingStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<TrainingStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("programHistory")]
    [InlineData("programs")]
    [InlineData("versions")]
    [InlineData("cycles")]
    [InlineData("programOperations")]
    [InlineData("primaryPrograms")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenProgramStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<ProgramStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("engineHistory")]
    [InlineData("engineStates")]
    [InlineData("engineCards")]
    [InlineData("engineOperations")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenProgressionStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<ProgressionStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("bodyHistory")]
    [InlineData("bodyStates")]
    [InlineData("bodyMetrics")]
    [InlineData("bodyEntries")]
    [InlineData("bodyGoals")]
    [InlineData("bodyPhotos")]
    [InlineData("bodyPhotoDeletes")]
    [InlineData("bodyOperations")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenBodyStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<BodyStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("socialHistory")]
    [InlineData("socialStates")]
    [InlineData("socialInvites")]
    [InlineData("socialContacts")]
    [InlineData("socialGrants")]
    [InlineData("socialOperations")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenSocialStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<SocialStore>(condition);

    [Theory(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    [InlineData("coachHistory")]
    [InlineData("coachStates")]
    [InlineData("coachInvites")]
    [InlineData("coachLinks")]
    [InlineData("coachAssignments")]
    [InlineData("coachProposals")]
    [InlineData("coachMessages")]
    [InlineData("coachNotices")]
    [InlineData("coachOperations")]
    [InlineData("restricted")]
    public Task ReadinessFailsClosedWhenCoachingStorageIsUnavailable(string condition) =>
        CheckUnavailableStorageAsync<CoachingStore>(condition);

    private static async Task CheckUnavailableStorageAsync<TStore>(string condition) where TStore : DbContext
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token, environment:
            typeof(TStore) == typeof(CoachingStore) ? Microsoft.Extensions.Hosting.Environments.Development : null);
        await using var scope = app.Services.CreateAsyncScope();
        var store = scope.ServiceProvider.GetRequiredService<TStore>();

        // The probe and the simulated fault share one connection. No schema or role
        // changes are committed, including when a request fails or the test is cancelled.
        await using var probe = app.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<TStore>();
            services.AddSingleton(store);
        }));
        using var client = probe.CreateClient();
        const string ready = "/api/health/ready";
        const string healthy = """{"status":"healthy"}""";
        Assert.Equal(healthy, await client.GetStringAsync(ready, token));
        await using (var transaction = await store.Database.BeginTransactionAsync(token))
        {
            await store.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '2s'", token);
            if (condition == "restricted")
            {
                var canSwitch = await store.Database
                    .SqlQueryRaw<bool>("""SELECT pg_has_role(current_user, 'pg_read_all_stats', 'SET') AS "Value" """)
                    .SingleAsync(token);
                Assert.SkipWhen(!canSwitch, "The test role cannot switch to pg_read_all_stats.");
            }
            var statement = condition switch
            {
                "billingHistory" => """ALTER TABLE billing."__EFMigrationsHistory" RENAME TO missing_history""",
                "billingStates" => """ALTER TABLE billing."States" RENAME TO missing_states""",
                "billingReceipts" => """ALTER TABLE billing."Receipts" RENAME TO missing_receipts""",
                "history" => """ALTER TABLE exercises."__EFMigrationsHistory" RENAME TO missing_history""",
                "custom" => """ALTER TABLE exercises."CustomExercises" RENAME TO missing_custom""",
                "notes" => """ALTER TABLE exercises."Notes" RENAME TO missing_notes""",
                "gyms" => """ALTER TABLE exercises."Gyms" RENAME TO missing_gyms""",
                "items" => """ALTER TABLE exercises."GymItems" RENAME TO missing_items""",
                "trainingHistory" => """ALTER TABLE training."__EFMigrationsHistory" RENAME TO missing_history""",
                "sessions" => """ALTER TABLE training."Sessions" RENAME TO missing_sessions""",
                "operations" => """ALTER TABLE training."Operations" RENAME TO missing_operations""",
                "clocks" => """ALTER TABLE training."OwnerClocks" RENAME TO missing_clocks""",
                "importReceipts" => """ALTER TABLE training."ImportReceipts" RENAME TO missing_import_receipts""",
                "importSources" => """ALTER TABLE training."ImportSources" RENAME TO missing_import_sources""",
                "programHistory" => """ALTER TABLE programs."__EFMigrationsHistory" RENAME TO missing_history""",
                "programs" => """ALTER TABLE programs."Programs" RENAME TO missing_programs""",
                "versions" => """ALTER TABLE programs."Versions" RENAME TO missing_versions""",
                "cycles" => """ALTER TABLE programs."Cycles" RENAME TO missing_cycles""",
                "programOperations" => """ALTER TABLE programs."Operations" RENAME TO missing_operations""",
                "primaryPrograms" => """ALTER TABLE programs."PrimaryPrograms" RENAME TO missing_primary""",
                "engineHistory" => """ALTER TABLE progression."__EFMigrationsHistory" RENAME TO missing_history""",
                "engineStates" => """ALTER TABLE progression."States" RENAME TO missing_states""",
                "engineCards" => """ALTER TABLE progression."Cards" RENAME TO missing_cards""",
                "engineOperations" => """ALTER TABLE progression."Operations" RENAME TO missing_operations""",
                "bodyHistory" => """ALTER TABLE body."__EFMigrationsHistory" RENAME TO missing_history""",
                "bodyStates" => """ALTER TABLE body."States" RENAME TO missing_states""",
                "bodyMetrics" => """ALTER TABLE body."Metrics" RENAME TO missing_metrics""",
                "bodyEntries" => """ALTER TABLE body."Entries" RENAME TO missing_entries""",
                "bodyGoals" => """ALTER TABLE body."Goals" RENAME TO missing_goals""",
                "bodyPhotos" => """ALTER TABLE body."Photos" RENAME TO missing_photos""",
                "bodyPhotoDeletes" => """ALTER TABLE body."PhotoDeletes" RENAME TO missing_deletes""",
                "bodyOperations" => """ALTER TABLE body."Operations" RENAME TO missing_operations""",
                "socialHistory" => """ALTER TABLE social."__EFMigrationsHistory" RENAME TO missing_history""",
                "socialStates" => """ALTER TABLE social."States" RENAME TO missing_states""",
                "socialInvites" => """ALTER TABLE social."Invites" RENAME TO missing_invites""",
                "socialContacts" => """ALTER TABLE social."Contacts" RENAME TO missing_contacts""",
                "socialGrants" => """ALTER TABLE social."Grants" RENAME TO missing_grants""",
                "socialOperations" => """ALTER TABLE social."Operations" RENAME TO missing_operations""",
                "coachHistory" => """ALTER TABLE coaching."__EFMigrationsHistory" RENAME TO missing_history""",
                "coachStates" => """ALTER TABLE coaching."States" RENAME TO missing_states""",
                "coachInvites" => """ALTER TABLE coaching."Invites" RENAME TO missing_invites""",
                "coachLinks" => """ALTER TABLE coaching."Links" RENAME TO missing_links""",
                "coachAssignments" => """ALTER TABLE coaching."Assignments" RENAME TO missing_assignments""",
                "coachProposals" => """ALTER TABLE coaching."Proposals" RENAME TO missing_proposals""",
                "coachMessages" => """ALTER TABLE coaching."Messages" RENAME TO missing_messages""",
                "coachNotices" => """ALTER TABLE coaching."Notices" RENAME TO missing_notices""",
                "coachOperations" => """ALTER TABLE coaching."Operations" RENAME TO missing_operations""",
                "restricted" => "SET LOCAL ROLE pg_read_all_stats",
                _ => throw new ArgumentOutOfRangeException(nameof(condition))
            };
            await store.Database.ExecuteSqlRawAsync(statement, token);

            using var unavailable = await client.GetAsync(ready, token);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
            Assert.True(unavailable.Headers.CacheControl?.NoStore);
            Assert.Equal("""{"status":"unhealthy"}""", await unavailable.Content.ReadAsStringAsync(token));
            Assert.Equal(healthy, await client.GetStringAsync("/api/health/live", token));
            await transaction.RollbackAsync(token);
        }
        Assert.Equal(healthy, await client.GetStringAsync(ready, token));
    }
}
