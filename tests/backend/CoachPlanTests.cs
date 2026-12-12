using System.Net;
using System.Text.Json;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact]
    public void CoachEditsPreserveTargetIdentityAndCannotIntroduceUnplannedLoad()
    {
        var goal = new PlanGoal(Guid.NewGuid(), "warmup", 10m, 4, 8, 2, null);
        var second = goal with { Id = Guid.NewGuid(), Kind = "work" };
        var item = new PlanItem(Guid.NewGuid(), Guid.NewGuid(), null, "manual", 0, 60, [goal, second]);
        var day = new PlanDay(Guid.NewGuid(), "A", null, [item]);
        var edit = new CoachEdit(Guid.NewGuid(), goal.Id, 1, 49999.999m, 1, 999);
        CoachPlans.Validate(goal, edit, "total");
        var result = CoachPlans.Replace(day, goal, edit);
        Assert.Equal(goal with { Weight = edit.Weight, RepsMin = 1, RepsMax = 999 }, result.Items[0].Sets[0]);
        Assert.Equal(second, result.Items[0].Sets[1]);
        Assert.Equal(goal, day.Items[0].Sets[0]);
        var body = goal with { Weight = null };
        CoachPlans.Validate(body, edit with { Weight = null }, "bodyweight");
        foreach (var invalid in new[]
        {
            edit with { Weight = null },
            edit with { Weight = -1 },
            edit with { Weight = 50000 },
            edit with { Weight = 10.0001m },
            edit with { RepsMin = 0 },
            edit with { RepsMax = 1000 },
            edit with { RepsMin = 12, RepsMax = 11 },
            edit with { Weight = goal.Weight, RepsMin = goal.RepsMin, RepsMax = goal.RepsMax }
        })
            Assert.Equal(400, Assert.Throws<ProgramFault>(() => CoachPlans.Validate(goal, invalid, "total")).Status);
        Assert.Throws<ProgramFault>(() => CoachPlans.Validate(body, edit, "bodyweight"));
        Assert.Throws<ProgramFault>(() => CoachPlans.Validate(body, edit, "total"));
        Assert.Throws<ProgramFault>(() => CoachPlans.Validate(goal, edit, "bodyweight"));
        Assert.Equal(409, Assert.Throws<ProgramFault>(() => CoachPlans.Validate(second, edit, "total")).Status);
    }

    private static CoachEdit ChangeTarget(CoachSlot slot, int reps, decimal? weight = null) =>
        new(slot.SlotId, slot.Day.Items[0].Sets[0].Id, slot.ProgramRevision, weight, reps, reps + 1);

    private static async Task<CoachProposal> ProposeAsync(LibraryOwner coach, LibraryOwner client, Guid link,
        CoachSlot slot, CoachEdit edit, CancellationToken ct)
    {
        await CoachActionAsync(coach, "propose", slot.AssignmentId, ct, edit);
        var proposal = Assert.Single((await CoachRoomAsync(client, link, ct)).Proposals);
        Assert.Equal(slot.Day.Items[0].Sets[0], proposal.Previous);
        Assert.Equal(edit, proposal.Edit);
        Assert.False(proposal.Stale);
        return proposal;
    }

    private static WorkoutCommand LaunchAdjusted(ProgramView program)
    {
        var launch = Launch(program);
        var target = program.Next!.CoachDay!.Items[0].Sets[0];
        var entry = launch.Data.Entries[0];
        entry.Sets[0] = entry.Sets[0] with { Weight = target.Weight, Reps = target.RepsMin };
        return launch;
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task OnlyClientApprovalChangesOneOccurrenceAndInvalidatesEarlierStarts() =>
        WithCoachOwnersAsync(async (coach, client, other, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct, results: false, feedback: false);
            var secondLink = await ConnectCoachAsync(coach, other, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var plan = ExamplePlan(exercise);
            var weeks = new PlanWeek[] { new(10, false), new(-20, true) };
            var source = await ApplyProgramAsync(coach, Publish(plan with
            {
                Blocks = [plan.Blocks[0] with { Weeks = weeks }]
            }), ct);
            var assignment = await AssignCoachAsync(coach, client, link, source.Id, source.Version, ct);
            await AssignCoachAsync(coach, other, secondLink, source.Id, source.Version, ct);
            var original = Assert.Single(await ProgramsAsync(client, ct));
            Assert.Equal(original.Id, assignment.CopyId);
            var room = await CoachRoomAsync(coach, link, ct);
            Assert.Null(Assert.Single(room.Assignments).CopyId);
            var first = room.Upcoming[0];
            Assert.Equal(11.006m, first.Day.Items[0].Sets[0].Weight);
            Assert.Equal(8.004m, room.Upcoming[1].Day.Items[0].Sets[0].Weight);
            var edit = ChangeTarget(first, 7, 12.345m);
            var proposal = await ProposeAsync(coach, client, link, first, edit, ct);
            Assert.Null((await ProgramAsync(client, original, ct)).Next!.CoachDay);
            await RejectCoachAsync(coach, CoachAction((await CoachBookAsync(coach, ct)).Revision,
                "approve", proposal.Id), ct);
            await RejectCoachAsync(other, CoachAction((await CoachBookAsync(other, ct)).Revision,
                "approve", proposal.Id), ct);
            var duplicate = CoachAction((await CoachBookAsync(coach, ct)).Revision, "propose", assignment.Id);
            await RejectCoachAsync(coach, duplicate with { Edit = edit }, ct, HttpStatusCode.Conflict,
                "pending_proposal");
            var approval = CoachAction((await CoachBookAsync(client, ct)).Revision, "approve", proposal.Id);
            await ApplyCoachAsync(client, approval, ct);
            await ApplyCoachAsync(client, approval, ct);
            var approved = await ProgramAsync(client, original, ct);
            Assert.Equal(original.Revision + 1, approved.Revision);
            Assert.Equal(original.Version + 1, approved.Version);
            Assert.Equal(JsonSerializer.Serialize(original.Plan), JsonSerializer.Serialize(approved.Plan));
            Assert.Equal(original.Slots[1], approved.Slots[1]);
            Assert.Equal(proposal.Previous with { Weight = edit.Weight, RepsMin = 7, RepsMax = 8 },
                approved.Next!.CoachDay!.Items[0].Sets[0]);
            Assert.Null(Assert.Single(await ProgramsAsync(other, ct)).Next!.CoachDay);
            Assert.Equal(source.Revision, (await ProgramAsync(coach, source, ct)).Revision);
            var duplicatePlan = await ApplyProgramAsync(client, Edit(approved, "copy"), ct);
            Assert.All(duplicatePlan.Slots, s => Assert.Null(s.CoachDay));
            using var stale = await SendWorkoutAsync(client, Launch(original), ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);

            var active = await ApplyWorkoutAsync(client, LaunchAdjusted(approved), ct);
            Assert.Equal(edit.Weight, active.Plan!.Day.Items[0].Sets[0].Weight);
            var future = Assert.Single((await CoachRoomAsync(coach, link, ct)).Upcoming);
            var next = await ProposeAsync(coach, client, link, future, ChangeTarget(future, 9, 8m), ct);
            await CoachActionAsync(client, "approve", next.Id, ct);
            Assert.Equal(active.Plan.Reference, (await LogAsync(client, ct)).Active!.Plan!.Reference);
            await ApplyWorkoutAsync(client, Next(active, "discard"), ct);
            var returned = await ProgramAsync(client, approved, ct);
            Assert.Equal(edit.Weight, returned.Next!.CoachDay!.Items[0].Sets[0].Weight);
            Assert.Equal(8m, returned.Slots[1].CoachDay!.Items[0].Sets[0].Weight);
            var again = await ApplyWorkoutAsync(client, LaunchAdjusted(returned), ct);
            var started = await ProgramAsync(client, returned, ct);
            var published = await ApplyProgramAsync(client, Publish(started.Plan, started), ct);
            Assert.NotNull(published.Next!.CoachDay);
            Assert.Null(published.Slots[1].CoachDay);
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Upcoming);
            await ApplyWorkoutAsync(client, Next(again, "discard"), ct);
            var restarted = await ProgramAsync(client, published, ct);
            Assert.Null(restarted.Next!.CoachDay);
            var closed = await ApplyWorkoutAsync(client, Complete(await ApplyWorkoutAsync(client, Launch(restarted), ct)), ct);
            Assert.Equal(11.006m, closed.Plan!.Day.Items[0].Sets[0].Weight);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task PendingCoachEditsRequireARecheckAfterStartMoveSkipOrPersonalPublication() =>
        WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var plan = ExamplePlan(exercise);
            var day = plan.Blocks[0].Days[0] with { Weekday = 3 };
            var block = plan.Blocks[0] with { Weeks = [new(0, false), new(0, false)], Days = [day] };
            var source = await ApplyProgramAsync(coach, Publish(plan with { Mode = "fixed", Blocks = [block] }), ct);
            var assignment = await AssignCoachAsync(coach, client, link, source.Id, source.Version, ct);
            var program = Assert.Single(await ProgramsAsync(client, ct));
            async Task<CoachSlot> CurrentAsync() => (await CoachRoomAsync(coach, link, ct)).Upcoming[0];
            async Task RejectStaleAsync()
            {
                var room = await CoachRoomAsync(client, link, ct);
                var stale = Assert.Single(room.Proposals);
                Assert.True(stale.Stale);
                await RejectCoachAsync(client, CoachAction(room.Revision, "approve", stale.Id), ct,
                    HttpStatusCode.Conflict, "stale_proposal");
                await CoachActionAsync(client, "reject", stale.Id, ct);
                Assert.Empty((await CoachRoomAsync(client, link, ct)).Proposals);
            }

            var first = await CurrentAsync();
            var offer = CoachAction((await CoachBookAsync(coach, ct)).Revision, "propose", assignment.Id);
            await RejectCoachAsync(coach, offer with { Edit = ChangeTarget(first, 7, 1m) }, ct,
                HttpStatusCode.BadRequest, "invalid_request");
            var pending = await ProposeAsync(coach, client, link, first, ChangeTarget(first, 7), ct);
            await CoachActionAsync(coach, "withdraw", pending.Id, ct);
            Assert.Null((await ProgramAsync(client, program, ct)).Next!.CoachDay);
            await ProposeAsync(coach, client, link, first, ChangeTarget(first, 7), ct);
            var moved = await ApplyProgramAsync(client, Edit(program, "move", first.SlotId,
                program.Next!.Date!.Value.AddDays(1)), ct);
            await RejectStaleAsync();
            first = await CurrentAsync();
            await ProposeAsync(coach, client, link, first, ChangeTarget(first, 7), ct);
            var active = await ApplyWorkoutAsync(client, Launch(moved), ct);
            await RejectStaleAsync();
            await ApplyWorkoutAsync(client, Next(active, "discard"), ct);
            first = await CurrentAsync();
            await ProposeAsync(coach, client, link, first, ChangeTarget(first, 7), ct);
            var latest = await ProgramAsync(client, moved, ct);
            var skipped = await ApplyProgramAsync(client, Edit(latest, "skip", first.SlotId), ct);
            await RejectStaleAsync();
            var last = await CurrentAsync();
            Assert.NotEqual(first.SlotId, last.SlotId);
            var accepted = await ProposeAsync(coach, client, link, last, ChangeTarget(last, 7), ct);
            await CoachActionAsync(client, "approve", accepted.Id, ct);
            latest = await ProgramAsync(client, skipped, ct);
            var movedAgain = await ApplyProgramAsync(client, Edit(latest, "move", last.SlotId,
                latest.Next!.Date!.Value.AddDays(1)), ct);
            Assert.Equal(7, movedAgain.Next!.CoachDay!.Items[0].Sets[0].RepsMin);
            last = await CurrentAsync();
            await ProposeAsync(coach, client, link, last, ChangeTarget(last, 10), ct);
            var privatePlan = movedAgain.Plan with { Name = "Private publication" };
            var manual = await ApplyProgramAsync(client, Publish(privatePlan, movedAgain), ct);
            Assert.Equal(movedAgain.Next.Date, manual.Next!.Date);
            Assert.Null(manual.Next.CoachDay);
            await RejectStaleAsync();
            var closed = await CoachRoomAsync(coach, link, ct);
            Assert.Empty(closed.Upcoming);
            Assert.DoesNotContain(privatePlan.Name, JsonSerializer.Serialize(closed));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ApprovalPreservesFinishedHistoryAndExpiresAtMidnightInTheClientPlanZone()
    {
        // A future start keeps this test independent of a real calendar rollover during setup.
        var clock = new InviteClock { Now = DateTimeOffset.UtcNow.AddDays(1) };
        return WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var plan = ExamplePlan(exercise);
            var day = plan.Blocks[0].Days[0] with { Weekday = 5 };
            var block = plan.Blocks[0] with { Weeks = [new(0, false), new(0, false)], Days = [day] };
            var source = await ApplyProgramAsync(coach, Publish(plan with { Mode = "fixed", Blocks = [block] }), ct);
            await AssignCoachAsync(coach, client, link, source.Id, source.Version, ct);
            var copy = Assert.Single(await ProgramsAsync(client, ct));
            var active = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var closed = await ApplyWorkoutAsync(client, Complete(active), ct);
            var slot = Assert.Single((await CoachRoomAsync(coach, link, ct)).Upcoming);
            var offer = await ProposeAsync(coach, client, link, slot, ChangeTarget(slot, 7), ct);
            await CoachActionAsync(client, "approve", offer.Id, ct);
            var after = await ProgramAsync(client, copy, ct);
            Assert.Equal(closed.Id, after.Slots[0].SessionId);
            Assert.Null(after.Slots[0].CoachDay);
            var history = Assert.Single((await LogAsync(client, ct)).History);
            Assert.Equal(JsonSerializer.Serialize(closed.Plan), JsonSerializer.Serialize(history.Plan));
            var zone = TimeZoneInfo.FindSystemTimeZoneById(copy.Plan.TimeZone);
            var tomorrow = after.Next!.Date!.Value.AddDays(1).ToDateTime(TimeOnly.MinValue);
            var midnight = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(tomorrow, zone));
            clock.Now = midnight.AddSeconds(-1);
            var today = await CoachRoomAsync(coach, link, ct);
            Assert.Equal(closed.Id, Assert.Single(today.Workouts).Id);
            var last = Assert.Single(today.Upcoming);
            var pending = await ProposeAsync(coach, client, link, last, ChangeTarget(last, 10), ct);
            clock.Now = midnight;
            var expired = await CoachRoomAsync(client, link, ct);
            Assert.Empty(expired.Upcoming);
            Assert.True(Assert.Single(expired.Proposals).Stale);
            await RejectCoachAsync(client, CoachAction(expired.Revision, "approve", pending.Id), ct,
                HttpStatusCode.Conflict, "stale_proposal");
            Assert.Equal(after.Version, (await ProgramAsync(client, after, ct)).Version);
        }, services => services.AddScoped<ICoachingService>(provider =>
            ActivatorUtilities.CreateInstance<CoachingService>(provider, clock)));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task CoachResultsUseOnlyAssignedPositionsAndWithdrawCommentsWithTheLastVisibleSet() =>
        WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var catalog = (await coach.ReadAsync(ct)).Exercises;
            var exercise = catalog.First(e => e.Load == "total");
            var alternative = catalog.First(e => e.Load == "bodyweight");
            var plan = ExamplePlan(exercise, alternative: alternative.Id);
            var source = await ApplyProgramAsync(coach, Publish(plan), ct);
            var assignment = await AssignCoachAsync(coach, client, link, source.Id, source.Version, ct);
            var program = Assert.Single(await ProgramsAsync(client, ct));
            var personal = await client.SaveAsync<Exercise>("exercises",
                new NewExercise("Private movement", "back", "machine", "pull", "total", ""), ct);
            var abandoned = await ApplyWorkoutAsync(client, Launch(program), ct);
            await ApplyWorkoutAsync(client, Next(abandoned, "discard"), ct);
            var free = await ApplyWorkoutAsync(client, Start(), ct);
            var extra = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "Private entry",
                [ExampleSet() with { Reps = 41, Weight = 1m, Done = true }]);
            await ApplyWorkoutAsync(client, Next(free, "finish", free.Data with { Entries = [extra] }), ct);
            var active = await ApplyWorkoutAsync(client, Launch(program), ct);
            Assert.Empty((await CoachRoomAsync(coach, link, ct)).Workouts);
            var entry = active.Data.Entries[0];
            var work = entry.Sets[0] with { Done = true, Reps = 7, Notes = "Private set" };
            var warmup = ExampleSet() with { Kind = "warmup", Weight = 2m, Reps = 3, Done = true };
            var drop = ExampleSet() with { Structure = "drop", Done = true, Segments = [new(4m, 4, 0), new(3m, 2, 1)] };
            var assigned = entry with { Sets = [work, warmup, drop, ExampleSet() with { Reps = 45 }] };
            var added = new WorkoutEntry(Guid.NewGuid(), personal.Id, 0, "",
                [ExampleSet() with { Reps = 99, Weight = 5m, Done = true }]);
            var data = active.Data with
            {
                Recovery = 2,
                Title = "Private title",
                Notes = "Private journal",
                Entries = [assigned, extra, added]
            };
            var completed = await ApplyWorkoutAsync(client, Next(active, "finish", data), ct);
            var room = await CoachRoomAsync(coach, link, ct);
            var visible = Assert.Single(room.Workouts);
            var date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(completed.StartedAt,
                TimeZoneInfo.FindSystemTimeZoneById(completed.TimeZone)).DateTime);
            Assert.Equal(new CoachWorkout(completed.Id, assignment.Id, completed.Revision, date, "kg", 1, 3, 10),
                visible);
            var json = JsonSerializer.Serialize(room, JsonSerializerOptions.Web);
            foreach (var secret in new[]
            {
                "Private", "recovery", "notes", personal.Id.ToString(), program.Id.ToString(),
                client.Id.ToString(), completed.TimeZone
            })
                Assert.DoesNotContain(secret, json);

            var comment = CoachAction(room.Revision, "comment", link, version: completed.Revision) with
            {
                WorkoutId = completed.Id,
                Text = "A comment"
            };
            await ApplyCoachAsync(coach, comment, ct);
            Assert.Single((await CoachRoomAsync(client, link, ct)).Messages);
            var replacement = entry with
            {
                ExerciseId = alternative.Id,
                Sets = [work with { Weight = null, Reps = 12 }]
            };
            var revised = await ApplyWorkoutAsync(client, Next(completed, "revise",
                data with { Entries = [replacement, extra] }), ct);
            room = await CoachRoomAsync(coach, link, ct);
            Assert.Equal(visible with { Revision = revised.Revision, CompletedSets = 1, Reps = 12 },
                Assert.Single(room.Workouts));
            await RejectCoachAsync(coach, comment with { OperationId = Guid.NewGuid(), BaseRevision = room.Revision },
                ct, HttpStatusCode.Conflict, "stale_workout");

            var latest = await ProgramAsync(client, program, ct);
            var privatePlan = await ApplyProgramAsync(client, Publish(latest.Plan, latest), ct);
            var standalone = await ApplyWorkoutAsync(client, Launch(privatePlan), ct);
            await ApplyWorkoutAsync(client, Complete(standalone), ct);
            Assert.Equal(revised.Id, Assert.Single((await CoachRoomAsync(coach, link, ct)).Workouts).Id);
            var hidden = added with { Id = entry.Id };
            await ApplyWorkoutAsync(client, Next(revised, "revise", data with { Entries = [hidden, extra] }), ct);
            room = await CoachRoomAsync(coach, link, ct);
            Assert.Empty(room.Workouts);
            Assert.Empty(room.Messages);
            Assert.Empty((await CoachRoomAsync(client, link, ct)).Messages);
            await RejectCoachAsync(coach, comment with { OperationId = Guid.NewGuid(), BaseRevision = room.Revision }, ct);
        });
}
