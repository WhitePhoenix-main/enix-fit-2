using System.IO.Compression;
using System.Net;
using System.Text.Json;
using EnixFit.Coaching;
using Xunit;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01_AFormerTrainerCanCancelOrDeclineButCannotClaimOrAcceptOnPro() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var coach = f.Owner;
            var client = f.Peer;
            var secret = NewInviteCode();
            var invite = CoachInviteAction(0, secret);
            await FeatureDeniedAsync(SendCoachAsync(coach, invite, ct), ct);
            await SimulateTierAsync(f.App, coach.Id, "trainer");
            var created = await ApplyCoachAsync(coach, invite, ct);
            await SimulateTierAsync(f.App, coach.Id, "pro");
            await FeatureDeniedAsync(SendCoachAsync(coach, invite, ct), ct);
            await RejectCoachAsync(client, CoachClaimAction(0, secret), ct);
            var active = await CoachBookAsync(coach, ct);
            Assert.Equal(created.Invite, active.Invite);
            var cancelled = await CoachActionAsync(coach, "cancelInvite", active.Invite!.Id, ct);
            Assert.Null(cancelled.Invite);
            await SimulateTierAsync(f.App, coach.Id, "trainer");
            var next = NewInviteCode();
            await ApplyCoachAsync(coach, CoachInviteAction(cancelled.Revision, next), ct);
            var claim = await ApplyCoachAsync(client, CoachClaimAction(0, next), ct);
            var id = Assert.Single(claim.Links).Id;
            var book = await CoachBookAsync(coach, ct);
            var notice = Assert.Single(book.Notices);
            await SimulateTierAsync(f.App, coach.Id, "free");
            await FeatureDeniedAsync(SendCoachAsync(coach, CoachAction(book.Revision, "accept", id), ct), ct);
            await FeatureDeniedAsync(SendCoachAsync(coach, CoachAction(book.Revision, "seen", notice.Id), ct), ct);
            Assert.Empty((await CoachBookAsync(coach, ct)).Notices);
            Assert.Empty((await CoachActionAsync(coach, "decline", id, ct)).Links);
            Assert.Empty((await CoachBookAsync(client, ct)).Links);
        }, realBilling: true);

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task L01_DowngradeHidesCoachResultsAndReplayButClientKeepsTheirProgramAndControls() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var coach = f.Owner;
            var client = f.Peer;
            await SimulateTierAsync(f.App, coach.Id, "trainer");
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var plan = await ApplyProgramAsync(coach, Publish(ExamplePlan(exercise)), ct);
            var assign = CoachAction((await CoachBookAsync(coach, ct)).Revision, "assign", link, plan.Id, 1);
            await ApplyCoachAsync(coach, assign, ct);
            var room = await CoachRoomAsync(client, link, ct);
            var assignment = Assert.Single(room.Assignments);
            await SimulateTierAsync(f.App, coach.Id, "free");
            await FeatureDeniedAsync(GetCoachRoomAsync(coach, link, ct), ct);
            await FeatureDeniedAsync(SendCoachAsync(coach, assign, ct), ct);
            await FeatureDeniedAsync(SendCoachAsync(coach, assign with { OperationId = Guid.NewGuid() }, ct), ct);
            await CoachActionAsync(client, "take", assignment.Id, ct);
            var copy = Assert.Single(await ProgramsAsync(client, ct));
            var done = await ApplyWorkoutAsync(client, Complete(await ApplyWorkoutAsync(client, Launch(copy), ct)), ct);
            var message = CoachAction((await CoachBookAsync(client, ct)).Revision, "comment", link, version: done.Revision)
                with
            { WorkoutId = done.Id, Text = "Private test message" };
            await ApplyCoachAsync(client, message, ct);
            var restricted = await CoachBookAsync(coach, ct);
            Assert.Empty(restricted.Notices);
            Assert.Equal(new CoachLink(link, true, "", "Coach", "active", false, false), Assert.Single(restricted.Links));
            using var archive = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.OK, archive.StatusCode);
            using var zip = new ZipArchive(await archive.Content.ReadAsStreamAsync(ct), ZipArchiveMode.Read);
            using var exported = JsonDocument.Parse(await EntryTextAsync(zip, "coaching.json", ct));
            var oldLink = exported.RootElement.GetProperty("links")[0];
            Assert.Equal(JsonValueKind.Null, oldLink.GetProperty("results").ValueKind);
            Assert.Equal(JsonValueKind.Null, oldLink.GetProperty("feedback").ValueKind);
            Assert.Equal(JsonValueKind.Null, exported.RootElement.GetProperty("assignments")[0].GetProperty("taken").ValueKind);
            Assert.DoesNotContain(message.Text!, exported.RootElement.GetRawText());
            await FeatureDeniedAsync(SendCoachAsync(coach, message with
            {
                OperationId = Guid.NewGuid(),
                BaseRevision = restricted.Revision
            }, ct), ct);
            var own = await CoachRoomAsync(client, link, ct);
            Assert.Equal(done.Id, Assert.Single(own.Workouts).Id);
            Assert.Equal(message.Text, Assert.Single(own.Messages).Text);
            await SimulateTierAsync(f.App, coach.Id, "trainer");
            Assert.Equal(done.Id, Assert.Single((await CoachRoomAsync(coach, link, ct)).Workouts).Id);
            await ApplyCoachAsync(client, CoachAction(own.Revision, "permissions", link)
                with
            { Feedback = false, Results = false }, ct);
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Workouts);
            await SimulateTierAsync(f.App, coach.Id, "pro");
            await CoachActionAsync(coach, "revoke", link, ct);
            Assert.Empty((await CoachBookAsync(client, ct)).Links);
            Assert.Equal(copy.Id, Assert.Single(await ProgramsAsync(client, ct)).Id);
            Assert.Equal(done.Id, Assert.Single((await LogAsync(client, ct)).History).Id);
            await SimulateTierAsync(f.App, coach.Id, "trainer");
            await DeniedRoomAsync(coach, link, ct);
            await RejectCoachAsync(coach, assign, ct);
        }, realBilling: true);
}
