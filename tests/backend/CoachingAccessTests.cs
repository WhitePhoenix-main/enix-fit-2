using System.Net;
using System.Text.Json;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task CoachingCodesCannotBeReissuedAfterExpiryOrCancellation()
    {
        var clock = new InviteClock();
        return WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var code = NewInviteCode();
            var invitation = await ApplyCoachAsync(coach, CoachInviteAction(0, code), ct);
            Assert.InRange((invitation.Invite!.ExpiresAt - clock.Now.AddHours(24)).Duration(), TimeSpan.Zero,
                TimeSpan.FromMicroseconds(1));
            clock.Now = invitation.Invite.ExpiresAt.AddMilliseconds(-1);
            Assert.NotNull((await CoachBookAsync(coach, ct)).Invite);
            clock.Now = invitation.Invite.ExpiresAt;
            Assert.Null((await CoachBookAsync(coach, ct)).Invite);
            await RejectCoachAsync(client, CoachClaimAction(0, code), ct);
            await RejectCoachAsync(coach, CoachInviteAction(1, code), ct);
            var fresh = NewInviteCode();
            var replaced = await ApplyCoachAsync(coach, CoachInviteAction(1, fresh), ct);
            await ApplyCoachAsync(coach, CoachAction(2, "cancelInvite", replaced.Invite!.Id), ct);
            await RejectCoachAsync(client, CoachClaimAction(0, fresh), ct);
            await RejectCoachAsync(client, CoachInviteAction(0, fresh), ct);
        }, services => services.AddScoped<ICoachingService>(provider =>
            ActivatorUtilities.CreateInstance<CoachingService>(provider, clock)));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ClientMustTakeAPublishedVersionAndPersonalAlternativesAreBlocked() =>
        WithCoachOwnersAsync(async (coach, client, outsider, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var personal = await coach.SaveAsync<Exercise>("exercises",
                new NewExercise("Private movement", "back", "machine", "pull", "total", "private description"), ct);
            var catalog = (await coach.ReadAsync(ct)).Exercises.First(e => !e.Custom);
            var start = (await CoachBookAsync(coach, ct)).Revision;
            foreach (var plan in new[] { ExamplePlan(personal), ExamplePlan(catalog, alternative: personal.Id) })
            {
                var privatePlan = await ApplyProgramAsync(coach, Publish(plan), ct);
                await RejectCoachAsync(coach, CoachAction(start, "assign", link, privatePlan.Id, 1),
                    ct, HttpStatusCode.Conflict, "private_exercise");
            }
            var foreign = await ApplyProgramAsync(outsider, Publish(ExamplePlan(catalog)), ct);
            await RejectCoachAsync(coach, CoachAction(start, "assign", link, foreign.Id, 1), ct);
            var program = await ApplyProgramAsync(coach, Publish(ExamplePlan(catalog)), ct);
            await RejectCoachAsync(client, CoachAction(2, "assign", link, program.Id, 1), ct);
            await RejectCoachAsync(coach, CoachAction(start, "assign", link, program.Id, 2), ct,
                HttpStatusCode.Conflict, "stale_program");
            var assign = CoachAction(start, "assign", link, program.Id, 1);
            await ApplyCoachAsync(coach, assign, ct);
            var offer = Assert.Single((await CoachRoomAsync(client, link, ct)).Assignments);
            Assert.Null(offer.CopyId);
            Assert.False(offer.Taken);
            Assert.Empty(await ProgramsAsync(client, ct));
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Upcoming);
            Assert.DoesNotContain(program.Id.ToString(), JsonSerializer.Serialize(offer));
            await RejectCoachAsync(coach, assign with { OperationId = Guid.NewGuid(), BaseRevision = start + 1 },
                ct, HttpStatusCode.Conflict, "already_assigned");
            await RejectCoachAsync(coach, CoachAction(start + 1, "take", offer.Id), ct);
            await RejectCoachAsync(outsider, CoachAction(0, "take", offer.Id), ct);
            var update = await ApplyProgramAsync(coach, Publish(program.Plan with { Name = "Updated" }, program), ct);
            await ApplyCoachAsync(coach, CoachAction(start + 1, "assign", link, program.Id, update.Version), ct);
            var review = await CoachRoomAsync(client, link, ct);
            Assert.Equal(2, review.Assignments.Length);
            Assert.Equal(program.Plan.Name, Assert.Single(review.Assignments, a => a.Id == offer.Id).Plan.Name);
            var take = CoachAction(review.Revision, "take", offer.Id);
            await Task.WhenAll(ApplyCoachAsync(client, take, ct), ApplyCoachAsync(client, take, ct));
            await CoachActionAsync(client, "take", offer.Id, ct);
            var copy = Assert.Single(await ProgramsAsync(client, ct));
            SameTemplate(program.Plan, copy.Plan);
            Assert.Equal(copy.Id, Assert.Single((await CoachRoomAsync(client, link, ct)).Assignments, a => a.Taken).CopyId);
            var coachRoom = await CoachRoomAsync(coach, link, ct);
            Assert.DoesNotContain(copy.Id.ToString(), JsonSerializer.Serialize(coachRoom));
            Assert.Null(Assert.Single(coachRoom.Assignments, a => a.Taken).CopyId);
            Assert.Single((await CoachBookAsync(coach, ct)).Notices, n => n.Kind == "taken");
        });

    private sealed class RejectOneCoachApproval : SaveChangesInterceptor
    {
        public bool Rejected { get; private set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (!Rejected && eventData.Context!.ChangeTracker.Entries<AssignmentRow>()
                .Any(a => a.Entity.ManagedVersion > 1))
            {
                Rejected = true;
                throw new InvalidOperationException("Synthetic failure after writing the new plan version.");
            }
            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ApprovalAndProgramVersionRollBackTogetherOnFailure()
    {
        var interceptor = new RejectOneCoachApproval();
        return WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var source = await ApplyProgramAsync(coach, Publish(ExamplePlan(exercise)), ct);
            var assignment = await AssignCoachAsync(coach, client, link, source.Id, 1, ct);
            var room = await CoachRoomAsync(coach, link, ct);
            var slot = Assert.Single(room.Upcoming);
            var target = slot.Day.Items[0].Sets[0];
            var edit = new CoachEdit(slot.SlotId, target.Id, slot.ProgramRevision, 9.10m, 4, 6);
            var propose = CoachAction(room.Revision, "propose", assignment.Id) with { Edit = edit };
            await ApplyCoachAsync(coach, propose, ct);
            await ApplyCoachAsync(coach, propose with { Edit = edit with { Weight = 9.1m } }, ct);
            var review = await CoachRoomAsync(client, link, ct);
            var proposal = Assert.Single(review.Proposals);
            var approval = CoachAction(review.Revision, "approve", proposal.Id);
            using var refused = await SendCoachAsync(client, approval, ct);
            Assert.Equal(HttpStatusCode.InternalServerError, refused.StatusCode);
            Assert.True(interceptor.Rejected);
            var unchanged = await CoachRoomAsync(client, link, ct);
            Assert.Equal(review.Revision, unchanged.Revision);
            Assert.Equal(proposal, Assert.Single(unchanged.Proposals));
            var original = Assert.Single(await ProgramsAsync(client, ct));
            Assert.Equal(1, original.Version);
            Assert.Null(original.Next!.CoachDay);
            await ApplyCoachAsync(client, approval, ct);
            Assert.Equal(2, Assert.Single(await ProgramsAsync(client, ct)).Version);
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Proposals);
        }, services => services.ConfigureDbContext<CoachingStore>(options => options.AddInterceptors(interceptor)));
    }

    private sealed class PauseRevoke : SaveChangesInterceptor
    {
        public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.Context!.ChangeTracker.Entries<CoachingLink>().Any(e => e.State == EntityState.Deleted))
            {
                Entered.TrySetResult();
                await Release.Task.WaitAsync(TimeSpan.FromSeconds(15), cancellationToken);
            }
            return result;
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task C04_ClientCanRestrictResultsAndRevokeWhileCoachPostsFromAnOpenRoom()
    {
        var gate = new PauseRevoke();
        return WithCoachOwnersAsync(async (coach, client, outsider, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var other = await ConnectCoachAsync(coach, outsider, ct);
            var catalog = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var template = await ApplyProgramAsync(coach, Publish(ExamplePlan(catalog)), ct);
            var assignment = await AssignCoachAsync(coach, client, link, template.Id, 1, ct);
            var copy = Assert.Single(await ProgramsAsync(client, ct));
            var active = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var finished = await ApplyWorkoutAsync(client, Complete(active), ct);
            var room = await CoachRoomAsync(coach, link, ct);
            Assert.Equal(finished.Id, Assert.Single(room.Workouts).Id);
            var comment = CoachAction(room.Revision, "comment", link, version: finished.Revision) with
            {
                WorkoutId = finished.Id,
                Text = "  Coaching message  "
            };
            await RejectCoachAsync(coach, comment with { Id = other }, ct);
            await RejectCoachAsync(outsider, comment, ct);
            await ApplyCoachAsync(coach, comment, ct);
            var message = Assert.Single((await CoachRoomAsync(client, link, ct)).Messages);
            Assert.True(message.ByCoach);
            Assert.Equal("Coaching message", message.Text);
            Assert.Empty((await CoachRoomAsync(coach, other, ct)).Messages);
            var clientBook = await CoachBookAsync(client, ct);
            var notice = Assert.Single(clientBook.Notices, n => n.Kind == "comment");
            Assert.DoesNotContain(message.Text, JsonSerializer.Serialize(clientBook));
            await RejectCoachAsync(outsider, CoachAction(0, "seen", notice.Id), ct);
            var settings = CoachAction(clientBook.Revision, "permissions", link) with
            {
                Results = true,
                Feedback = false
            };
            await RejectCoachAsync(coach, settings, ct);
            var reduced = await ApplyCoachAsync(client, settings, ct);
            Assert.DoesNotContain(reduced.Notices, n => n.Kind == "comment");
            var restricted = await CoachRoomAsync(coach, link, ct);
            Assert.Single(restricted.Workouts);
            Assert.Empty(restricted.Messages);
            await RejectCoachAsync(coach, comment, ct);
            await RejectCoachAsync(coach, comment with { OperationId = Guid.NewGuid() }, ct);
            var off = await ApplyCoachAsync(client, settings with
            {
                OperationId = Guid.NewGuid(),
                BaseRevision = reduced.Revision,
                Results = false
            }, ct);
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Workouts);
            var restored = await ApplyCoachAsync(client, settings with
            {
                OperationId = Guid.NewGuid(),
                BaseRevision = off.Revision,
                Feedback = true
            }, ct);
            var restoredRoom = await CoachRoomAsync(coach, link, ct);
            Assert.Equal(message, Assert.Single(restoredRoom.Messages));
            var reply = comment with
            {
                OperationId = Guid.NewGuid(),
                BaseRevision = restored.Revision,
                Text = "Client reply"
            };
            var sent = await ApplyCoachAsync(client, reply, ct);
            Assert.False((await CoachRoomAsync(coach, link, ct)).Messages.Single(m => m.Text == reply.Text).ByCoach);
            var before = (await CoachBookAsync(coach, ct)).Revision;
            var revoke = CoachAction(sent.Revision, "revoke", link);
            var closing = ApplyCoachAsync(client, revoke, ct);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(15), ct);
            var late = RejectCoachAsync(coach, comment with { OperationId = Guid.NewGuid(), BaseRevision = before }, ct);
            gate.Release.TrySetResult();
            var closed = await closing;
            await late;
            Assert.Empty(closed.Links);
            Assert.Empty(closed.Notices);
            await DeniedRoomAsync(coach, link, ct);
            await DeniedRoomAsync(client, link, ct);
            await RejectCoachAsync(coach, comment, ct);
            await RejectCoachAsync(client, reply, ct);
            await RejectCoachAsync(client, CoachAction(sent.Revision, "take", assignment.Id), ct);
            await RejectCoachAsync(coach, CoachAction(before, "assign", link, template.Id, 1), ct);
            var final = await CoachBookAsync(coach, ct);
            Assert.Equal(other, Assert.Single(final.Links).Id);
            Assert.DoesNotContain(final.Notices, n => n.LinkId == link);
            Assert.Empty((await ApplyCoachAsync(client, revoke, ct)).Links);
            Assert.Equal(finished.Id, Assert.Single((await LogAsync(client, ct)).History).Id);
            var current = Assert.Single(await ProgramsAsync(client, ct));
            Assert.Equal(copy.Id, current.Id);
            var next = await ApplyWorkoutAsync(client, Launch(current), ct);
            Assert.Equal("active", next.Status);
            var newLink = await ConnectCoachAsync(coach, client, ct);
            Assert.NotEqual(link, newLink);
            Assert.Empty((await CoachRoomAsync(coach, newLink, ct)).Assignments);
            Assert.Empty((await CoachRoomAsync(coach, newLink, ct)).Messages);
            Assert.Equal(next.Id, (await LogAsync(client, ct)).Active!.Id);
        }, services => services.ConfigureDbContext<CoachingStore>(options => options.AddInterceptors(gate)));
    }
}
