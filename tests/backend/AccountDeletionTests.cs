using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private sealed class PauseAccountSuspension : SaveChangesInterceptor
    {
        internal TaskCompletionSource HoldingLock { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal TaskCompletionSource Resume { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.Context!.ChangeTracker.Entries<ApplicationUser>()
                .Any(e => e.Entity.DeleteAt != null && e.State == EntityState.Modified))
            {
                HoldingLock.TrySetResult();
                await Resume.Task.WaitAsync(TimeSpan.FromSeconds(15), cancellationToken);
            }
            return result;
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task SignInCannotOpenAnotherSessionDuringAccountSuspension()
    {
        var gate = new PauseAccountSuspension();
        return WithPrivacyAsync(async (fixture, ct) =>
        {
            using var second = Browser(fixture.App);
            var guest = await CsrfAsync(second, ct);
            var deleting = fixture.DeleteAsync(ct);
            await gate.HoldingLock.Task.WaitAsync(TimeSpan.FromSeconds(15), ct);
            var attempt = SendAsync(second, "auth/login", guest.Token, fixture.Credentials, ct);
            gate.Resume.TrySetResult();
            await deleting;
            using var login = await attempt;
            Assert.Equal(HttpStatusCode.Conflict, login.StatusCode);
            Assert.Null((await CsrfAsync(second, ct)).Id);
            await using var scope = fixture.App.Services.CreateAsyncScope();
            var users = scope.ServiceProvider.GetRequiredService<IdentityStore>();
            Assert.False(await users.Sessions.AnyAsync(s => s.UserId == fixture.Owner.Id, ct));
        }, services => services.ConfigureDbContext<IdentityStore>(options => options.AddInterceptors(gate)));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task I03_DeletionRevokesAllSessionsAndClosesLinksUntilAuthenticatedCancellation() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var a = f.Owner;
            var b = f.Peer;
            var contact = await BefriendAsync(a, b, ct);
            var connection = await ConnectCoachAsync(a, b, ct);
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var source = await ApplyProgramAsync(a, Publish(ExamplePlan(exercise)), ct);
            var issued = await ApplySocialAsync(a, await ShareActionAsync(a, contact, source, ct), ct);
            var grant = Assert.Single(issued.Shares);
            await ReadGrantAsync(b, grant.Id, ct);
            var assignment = await AssignCoachAsync(a, b, connection, source.Id, 1, ct);
            Assert.NotNull(assignment.CopyId);
            var secret = NewInviteCode();
            await ApplyCoachAsync(a, CoachInviteAction((await CoachBookAsync(a, ct)).Revision, secret), ct);
            using var another = Browser(f.App);
            var csrf = (await CsrfAsync(another, ct)).Token;
            using var loggedIn = await SendAsync(another, "auth/login", csrf, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.OK, loggedIn.StatusCode);
            using var replayed = Browser(f.App);
            replayed.DefaultRequestHeaders.Add("Cookie", f.Cookie);
            Assert.Equal(a.Id, (await CsrfAsync(replayed, ct)).Id);
            var due = await f.DeleteAsync(ct);
            Assert.InRange((due - f.Clock.Now.AddHours(168)).Duration(), TimeSpan.Zero, TimeSpan.FromMicroseconds(1));
            foreach (var browser in new[] { a.Client, another, replayed })
            {
                using var denied = await browser.GetAsync("/api/v1/profile", ct);
                Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            }
            await DeniedRoomAsync(b, connection, ct);
            await DeniedGrantAsync(b, grant.Id, ct);
            Assert.Empty((await SocialAsync(b, ct)).Contacts);
            Assert.Empty((await SocialAsync(b, ct)).Shares);
            Assert.Empty((await CoachBookAsync(b, ct)).Links);
            Assert.Empty((await CoachBookAsync(b, ct)).Notices);
            await RejectCoachAsync(b, CoachClaimAction((await CoachBookAsync(b, ct)).Revision, secret), ct);
            await RejectCoachAsync(b, CoachAction((await CoachBookAsync(b, ct)).Revision, "take", assignment.Id), ct);
            await RejectSocialAsync(b, SocialAction((await SocialAsync(b, ct)).Revision, "import", grant.Id), ct);
            Assert.Equal(assignment.CopyId, Assert.Single(await ProgramsAsync(b, ct)).Id);

            var guest = await CsrfAsync(a.Client, ct);
            Assert.Null(guest.Id);
            var wrong = new Credentials { Email = f.Credentials.Email, Password = "incorrect" };
            using var bad = await SendAsync(a.Client, "auth/login", guest.Token, wrong, ct);
            Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
            Assert.DoesNotContain("deleteAt", await bad.Content.ReadAsStringAsync(ct));
            using var pending = await SendAsync(a.Client, "auth/login", guest.Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.Conflict, pending.StatusCode);
            using var body = JsonDocument.Parse(await pending.Content.ReadAsStringAsync(ct));
            Assert.Equal("deletion_pending", body.RootElement.GetProperty("code").GetString());
            Assert.Equal(due, body.RootElement.GetProperty("deleteAt").GetDateTimeOffset());
            Assert.Null((await CsrfAsync(a.Client, ct)).Id);
            using var refused = await SendAsync(a.Client, "auth/cancel-deletion", guest.Token, wrong, ct);
            Assert.Equal(HttpStatusCode.Unauthorized, refused.StatusCode);
            f.Clock.Now = due.AddMilliseconds(-1);
            Assert.False(await f.PurgeAsync(ct));
            using var cancelled = await SendAsync(a.Client, "auth/cancel-deletion", guest.Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);
            Assert.Null((await CsrfAsync(a.Client, ct)).Id);
            Assert.Null((await CsrfAsync(replayed, ct)).Id);
            Assert.Null((await CsrfAsync(another, ct)).Id);
            f.Clock.Now = due.AddDays(1);
            Assert.False(await f.PurgeAsync(ct));
            using var again = await SendAsync(a.Client, "auth/login", guest.Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            Assert.Equal(a.Id, (await CsrfAsync(a.Client, ct)).Id);
            Assert.Single((await CoachRoomAsync(b, connection, ct)).Assignments);
            Assert.Equal(grant.Id, (await ReadGrantAsync(b, grant.Id, ct)).Share.Id);
            await using var scope = f.App.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<IdentityStore>();
            Assert.Equal(1, await db.Sessions.CountAsync(s => s.UserId == a.Id, ct));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task I03_DeadlineCannotBeExtendedAndStorageCleanupSurvivesAccountCascade() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var a = f.Owner;
            var b = f.Peer;
            var contact = await BefriendAsync(a, b, ct);
            var connection = await ConnectCoachAsync(a, b, ct);
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var source = await ApplyProgramAsync(a, Publish(ExamplePlan(exercise)), ct);
            var issued = await ApplySocialAsync(a, await ShareActionAsync(a, contact, source, ct), ct);
            var grant = Assert.Single(issued.Shares);
            await ApplySocialAsync(b, await GrantActionAsync(b, "import", grant.Id, ct), ct);
            var assignment = await AssignCoachAsync(a, b, connection, source.Id, 1, ct);
            var copies = await ProgramsAsync(b, ct);
            Assert.Equal(2, copies.Length);
            var upload = PhotoTests.Squares();
            var photo = Assert.Single((await SavePhotoAsync(a, upload, ct)).Photos);
            var key = Assert.Single(f.Storage.Files).Key;
            await a.SaveAsync<Exercise>("exercises",
                new NewExercise("To be removed", "back", "machine", "pull", "total", ""), ct);
            var open = await ApplyWorkoutAsync(a, Launch(source), ct);
            await ApplyWorkoutAsync(a, Complete(open), ct);
            var due = await f.DeleteAsync(ct);
            f.Clock.Now = due;
            var guest = await CsrfAsync(a.Client, ct);
            using var refused = await SendAsync(a.Client, "auth/cancel-deletion", guest.Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.Unauthorized, refused.StatusCode);
            await using var scope = f.App.Services.CreateAsyncScope();
            var services = scope.ServiceProvider;
            var db = services.GetRequiredService<IdentityStore>();
            var cleaner = services.GetRequiredService<AccountPurge>();
            Assert.Contains(a.Id, await cleaner.DueAsync(ct));
            Assert.True(await f.PurgeAsync(ct));
            Assert.False(await f.PurgeAsync(ct));
            Assert.False(await db.Users.AnyAsync(u => u.Id == a.Id, ct));
            Assert.False(await db.Profiles.AnyAsync(p => p.UserId == a.Id, ct));
            Assert.False(await db.Sessions.AnyAsync(s => s.UserId == a.Id, ct));
            Assert.False(await services.GetRequiredService<ExerciseStore>().CustomExercises.AnyAsync(e => e.OwnerId == a.Id, ct));
            Assert.False(await services.GetRequiredService<ProgramStore>().Programs.AnyAsync(p => p.OwnerId == a.Id, ct));
            Assert.False(await services.GetRequiredService<TrainingStore>().Sessions.AnyAsync(s => s.OwnerId == a.Id, ct));
            Assert.False(await services.GetRequiredService<SocialStore>().Contacts.AnyAsync(l => l.Id == contact, ct));
            Assert.False(await services.GetRequiredService<CoachingStore>().Assignments.AnyAsync(x => x.Id == assignment.Id, ct));
            var body = services.GetRequiredService<BodyStore>();
            Assert.False(await body.Photos.AnyAsync(p => p.OwnerId == a.Id, ct));
            var pending = await body.PhotoDeletes.AsNoTracking().SingleAsync(p => p.OwnerId == a.Id, ct);
            Assert.Equal(photo.Id, pending.PhotoId);
            var cleanup = services.GetRequiredService<PhotoCleanup>();
            f.Storage.FailDelete = true;
            await cleanup.TryRemoveAsync(pending, ct);
            Assert.True(f.Storage.Files.ContainsKey(key));
            Assert.True(await body.PhotoDeletes.AnyAsync(p => p.OwnerId == a.Id, ct));
            f.Storage.FailDelete = false;
            await body.PhotoDeletes.Where(p => p.OwnerId == a.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(p => p.DueAt, DateTimeOffset.UtcNow.AddMinutes(-1)), ct);
            await cleanup.TryRemoveAsync(pending, ct);
            Assert.Empty(f.Storage.Files);
            Assert.False(await body.PhotoDeletes.AnyAsync(p => p.OwnerId == a.Id, ct));
            await DeniedGrantAsync(b, grant.Id, ct);
            await DeniedRoomAsync(b, connection, ct);
            Assert.Equal(copies.Select(p => p.Id).Order(), (await ProgramsAsync(b, ct)).Select(p => p.Id).Order());
            using var missing = await SendAsync(a.Client, "auth/login", guest.Token, f.Credentials, ct);
            Assert.Equal(HttpStatusCode.Unauthorized, missing.StatusCode);
        });
}
