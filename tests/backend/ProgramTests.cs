using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;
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
    private static ProgramPlan ExamplePlan(Exercise exercise, int days = 1, Guid? alternative = null)
    {
        PlanDay Day(int index)
        {
            var goal = new PlanGoal(Guid.NewGuid(), "work", exercise.Load == "bodyweight" ? null : 10.005m,
                6, 9, 0, 9.5m);
            var item = new PlanItem(Guid.NewGuid(), exercise.Id, alternative, "double", 2, 60, [goal]);
            return new(Guid.NewGuid(), ((char)('A' + index)).ToString(), null, [item]);
        }
        var block = new PlanBlock(Guid.NewGuid(), "Block", ["quads"], [new(0, false)],
            Enumerable.Range(0, days).Select(Day).ToArray());
        return new("Plan", "floating", new DateOnly(2025, 1, 1), "UTC", "kg", [block]);
    }

    private static ProgramCommand Publish(ProgramPlan plan, ProgramView? old = null) =>
        new(Guid.NewGuid(), "publish", old?.Id, old?.Revision ?? 0, plan, null, null);

    private static ProgramCommand Edit(ProgramView current, string action, Guid? slot = null, DateOnly? date = null) =>
        new(Guid.NewGuid(), action, current.Id, current.Revision, null, slot, date);

    private static async Task<HttpResponseMessage> SendProgramAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/programs/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<ProgramView> ApplyProgramAsync(LibraryOwner actor, ProgramCommand command,
        CancellationToken ct, int? applied = null)
    {
        using var response = await SendProgramAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var view = (await response.Content.ReadFromJsonAsync<ProgramView>(ct))!;
        Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
        Assert.Equal((applied ?? view.Revision).ToString(),
            Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        return view;
    }

    private static async Task<ProgramView[]> ProgramsAsync(LibraryOwner actor, CancellationToken ct)
    {
        using var response = await actor.Client.GetAsync("/api/v1/programs", ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var book = (await response.Content.ReadFromJsonAsync<ProgramBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        return book.Programs;
    }

    private static async Task<ProgramView> ProgramAsync(LibraryOwner actor, ProgramView view, CancellationToken ct) =>
        Assert.Single(await ProgramsAsync(actor, ct), item => item.Id == view.Id);

    private static WorkoutCommand Launch(ProgramView view, PlanSlot? slot = null)
    {
        slot ??= view.Next!;
        var block = view.Plan.Blocks.Single(b => b.Id == slot.BlockId);
        var day = block.Days.Single(d => d.Id == slot.DayId);
        var delta = block.Weeks[slot.Week - 1].WeightDeltaPct;
        var entries = day.Items.Select(item => new WorkoutEntry(item.Id, item.ExerciseId, item.Group, "",
            item.Sets.Select(goal => ExampleSet() with
            {
                Id = goal.Id,
                Kind = goal.Kind,
                Weight = goal.Weight == null ? null :
                    Math.Round(goal.Weight.Value * (100 + delta) / 100, 3, MidpointRounding.AwayFromZero),
                Reps = goal.RepsMin
            }).ToArray())).ToArray();
        return Start() with
        {
            TimeZone = view.Plan.TimeZone,
            Unit = view.Plan.Unit,
            Plan = new(view.Id, view.Version, slot.Id),
            Data = new(day.Name, "", entries, null, 0)
        };
    }

    private static WorkoutCommand Complete(WorkoutSession session)
    {
        var entry = session.Data.Entries[0];
        var done = entry with { Sets = [entry.Sets[0] with { Done = true }] };
        return Next(session, "finish", session.Data with { Entries = [done] });
    }

    [Fact]
    public async Task ProgramContractRequiresAuthenticationAndPreservesModuleBoundaries()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync("/api/v1/programs", ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        using var oversized = new StringContent(new string(' ', 1024 * 1024 + 1), Encoding.UTF8, "application/json");
        using var rejected = await client.PostAsync("/api/v1/programs/operations", oversized, ct);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, rejected.StatusCode);
        using var limit = new StringContent(new string(' ', 1024 * 1024), Encoding.UTF8, "application/json");
        using var allowed = await client.PostAsync("/api/v1/programs/operations", limit, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, allowed.StatusCode);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var post = schema.RootElement.GetProperty("paths").GetProperty("/api/v1/programs/operations").GetProperty("post");
        Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
        var headers = post.GetProperty("parameters").EnumerateArray().Where(param =>
            param.GetProperty("required").GetBoolean()).Select(param => param.GetProperty("name").GetString()).ToArray();
        Assert.Contains("X-CSRF-TOKEN", headers);
        Assert.Contains("X-Expected-Actor", headers);
        var contracts = schema.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var type in new[] { "WorkoutCommand", "WorkoutSession" })
        {
            var workout = contracts.GetProperty(type);
            Assert.True(workout.GetProperty("properties").TryGetProperty("plan", out _));
            Assert.DoesNotContain(workout.GetProperty("required").EnumerateArray(), p => p.GetString() == "plan");
        }
        Assert.DoesNotContain(typeof(ProgramPlan).Assembly.GetReferencedAssemblies(),
            reference => reference.Name is "EnixFit.Training" or "EnixFit.Identity");
        Assert.DoesNotContain(typeof(Exercise).Assembly.GetReferencedAssemblies(),
            reference => reference.Name is "EnixFit.Programs" or "EnixFit.Training");
        Assert.DoesNotContain(typeof(ProgramPlan).Assembly.GetExportedTypes(),
            type => typeof(DbContext).IsAssignableFrom(type));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ProgramOwnershipValidationAndConcurrentCopiesAreIsolated() => WithOwnersAsync(async (a, b, ct) =>
    {
        var personal = await a.SaveAsync<Exercise>("exercises",
            new NewExercise("Личное", "back", "machine", "pull", "total", ""), ct);
        var body = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
        var plan = ExamplePlan(personal, alternative: body.Id);
        var publish = Publish(plan);
        using var mismatch = await SendProgramAsync(a, publish, ct, b.Id);
        Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
        using var missing = await SendProgramAsync(a, publish, ct, csrf: false);
        Assert.Equal(HttpStatusCode.Forbidden, missing.StatusCode);
        using var inaccessible = await SendProgramAsync(b, Publish(ExamplePlan(body, alternative: personal.Id)), ct);
        Assert.Equal(HttpStatusCode.NotFound, inaccessible.StatusCode);
        using var invalid = await SendProgramAsync(a, Publish(plan with { Blocks = [] }), ct);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var block = plan.Blocks[0];
        var day = block.Days[0];
        var item = day.Items[0];
        var goal = item.Sets[0];
        ProgramPlan WithItem(PlanItem value) => plan with
        {
            Blocks = [block with { Days = [day with { Items = [value] }] }]
        };
        foreach (var malformed in new[]
        {
            plan with { Blocks = [block with { Priorities = ["quads", "quads"] }] },
            plan with { Blocks = [block with { Weeks = [new(101, true)] }] },
            plan with { Blocks = [block with { Days = [day, day] }] },
            plan with { Mode = "fixed" },
            WithItem(item with { AlternativeId = item.ExerciseId }),
            WithItem(item with { ExerciseId = body.Id, AlternativeId = null }),
            WithItem(item with { Strategy = "unknown" }),
            WithItem(item with { RestSeconds = 3601 }),
            WithItem(item with { Sets = [goal with { RepsMin = 10, RepsMax = 9 }] }),
            WithItem(item with { Sets = [goal with { Weight = 49999.9991m }] }),
            WithItem(item with { Sets = [goal with { Rir = 0.1m }] }),
            WithItem(item with { Sets = [goal with { Rpe = 0 }] })
        })
        {
            using var refused = await SendProgramAsync(a, Publish(malformed), ct);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        }
        Assert.Empty(await ProgramsAsync(a, ct));
        var view = await ApplyProgramAsync(a, publish, ct);
        using var foreign = await SendProgramAsync(b, Edit(view, "copy"), ct);
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        Assert.Empty(await ProgramsAsync(b, ct));
        using var reused = await SendProgramAsync(a, publish with { Plan = plan with { Name = "Changed" } }, ct);
        Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
        var copy = Edit(view, "copy");
        var copies = await Task.WhenAll(ApplyProgramAsync(a, copy, ct), ApplyProgramAsync(a, copy, ct));
        Assert.Equal(copies[0].Id, copies[1].Id);
        Assert.NotEqual(view.Id, copies[0].Id);
        Assert.NotEqual(view.Next!.Id, copies[0].Next!.Id);
        Assert.NotEqual(view.Next.DayId, copies[0].Next!.DayId);
        var original = view.Plan.Blocks[0].Days[0].Items[0];
        var duplicate = copies[0].Plan.Blocks[0].Days[0].Items[0];
        Assert.NotEqual(original.Id, duplicate.Id);
        Assert.NotEqual(original.Sets[0].Id, duplicate.Sets[0].Id);
        Assert.Equal(original.ExerciseId, duplicate.ExerciseId);
        var changed = await ApplyProgramAsync(a, Publish(copies[0].Plan with { Name = "New" }, copies[0]), ct);
        Assert.Equal(2, changed.Version);
        Assert.Equal(2, (await ProgramsAsync(a, ct)).Length);
        Assert.Equal("Plan", (await ProgramAsync(a, view, ct)).Plan.Name);
        using var stale = await SendProgramAsync(a, Publish(copies[0].Plan, copies[0]), ct);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        var copyReplay = await ApplyProgramAsync(a, copy, ct, applied: 1);
        Assert.Equal(2, copyReplay.Version);
        Assert.Equal("New", copyReplay.Plan.Name);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task VersionedGoalsSurvivePublicationReplacementAndHistoryEdits() => WithOwnersAsync(async (a, b, ct) =>
    {
        var exercises = (await a.ReadAsync(ct)).Exercises;
        var original = exercises.First(e => e.Load == "total");
        var alternative = exercises.First(e => e.Load == "bodyweight");
        var plan = ExamplePlan(original, alternative: alternative.Id);
        var block = plan.Blocks[0] with { Weeks = [new(10, false), new(-20, true)] };
        var finalBlock = ExamplePlan(original).Blocks[0] with { Name = "Final", Priorities = ["chest"] };
        var program = await ApplyProgramAsync(a, Publish(plan with { Blocks = [block, finalBlock] }), ct);
        var start = Launch(program);
        using var denied = await SendWorkoutAsync(b, start, ct);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        var forged = start with { Data = start.Data with { Title = "forged" } };
        using var invalid = await SendWorkoutAsync(a, forged, ct);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(program.Revision, (await ProgramAsync(a, program, ct)).Revision);
        var opened = await ApplyWorkoutAsync(a, start, ct);
        var snapshot = Assert.IsType<PlanSnapshot>(opened.Plan);
        Assert.Equal(start.Plan, snapshot.Reference);
        Assert.Equal(11.006m, snapshot.Day.Items[0].Sets[0].Weight);
        Assert.Equal(0m, snapshot.Day.Items[0].Sets[0].Rir);
        Assert.Null(opened.Data.Entries[0].Sets[0].Rir);
        Assert.False(opened.Data.Entries[0].Sets[0].Done);
        Assert.Contains(snapshot.Exercises!, item => item.ExerciseId == alternative.Id && item.Ru == alternative.Ru.Name);
        using var injection = await SendWorkoutAsync(a, Next(opened, "save") with { Plan = start.Plan }, ct);
        Assert.Equal(HttpStatusCode.BadRequest, injection.StatusCode);
        var reserved = await ProgramAsync(a, program, ct);
        Assert.Equal("started", reserved.Next!.Status);
        using var protectedDay = await SendProgramAsync(a, Publish(ExamplePlan(original), reserved), ct);
        Assert.Equal(HttpStatusCode.Conflict, protectedDay.StatusCode);
        var updated = await ApplyProgramAsync(a, Publish(reserved.Plan with { Name = "Version 2" }, reserved), ct);
        Assert.Equal(2, updated.Version);
        Assert.Equal(reserved.Next.Id, updated.Next!.Id);
        var entry = opened.Data.Entries[0];
        var changed = entry with
        {
            ExerciseId = alternative.Id,
            Sets = [entry.Sets[0] with { Weight = null, Done = true }]
        };
        var finished = await ApplyWorkoutAsync(a, Next(opened, "finish", opened.Data with { Entries = [changed] }), ct);
        Assert.Equal(alternative.Id, finished.Snapshots[0].ExerciseId);
        Assert.Equal(original.Id, finished.Plan!.Day.Items[0].ExerciseId);
        Assert.Equal("Plan", finished.Plan.ProgramName);
        Assert.Equal(1, finished.Plan.Reference.Version);
        var edited = await ApplyWorkoutAsync(a, Next(finished, "revise", finished.Data with { Notes = "new" }), ct);
        Assert.Equal(JsonSerializer.Serialize(snapshot), JsonSerializer.Serialize(edited.Plan));
        var second = await ProgramAsync(a, program, ct);
        Assert.Equal(2, second.Next!.Week);
        using var old = await SendWorkoutAsync(a, Launch(program), ct);
        Assert.Equal(HttpStatusCode.Conflict, old.StatusCode);
        var deload = await ApplyWorkoutAsync(a, Launch(second), ct);
        Assert.True(deload.Plan!.Deload);
        Assert.Equal(8.004m, deload.Plan.Day.Items[0].Sets[0].Weight);
        var closed = await ApplyWorkoutAsync(a, Complete(deload), ct);
        Assert.True(closed.Plan!.Deload);
        var final = await ProgramAsync(a, program, ct);
        Assert.Equal(finalBlock.Id, final.Next!.BlockId);
        Assert.Equal(1, final.Next.Week);
        Assert.Equal(3, final.Next.Ordinal);
        var repeat = await ApplyWorkoutAsync(a, Start() with { RepeatedFrom = closed.Id }, ct);
        Assert.Null(repeat.Plan);
        Assert.Equal(final.Revision, (await ProgramAsync(a, program, ct)).Revision);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FloatingCycleAdvancesOnlyOnConfirmedFinishOrSkip() => WithOwnersAsync(async (a, _, ct) =>
    {
        var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
        var view = await ApplyProgramAsync(a, Publish(ExamplePlan(exercise, days: 4)), ct);
        var originalIds = view.Slots.Select(s => s.Id).ToArray();
        using var wrong = await SendWorkoutAsync(a, Launch(view, view.Slots[1]), ct);
        Assert.Equal(HttpStatusCode.Conflict, wrong.StatusCode);
        using var ahead = await SendProgramAsync(a, Edit(view, "skip", view.Slots[2].Id), ct);
        Assert.Equal(HttpStatusCode.Conflict, ahead.StatusCode);
        var abandoned = await ApplyWorkoutAsync(a, Launch(view), ct);
        var cancelled = await ApplyWorkoutAsync(a, Next(abandoned, "discard"), ct);
        Assert.Null(cancelled.Plan);
        view = await ProgramAsync(a, view, ct);
        Assert.Equal(originalIds[0], view.Next!.Id);
        Assert.Equal("pending", view.Next.Status);
        for (var i = 0; i < 4; i++)
        {
            if (i == 3)
            {
                var free = await ApplyWorkoutAsync(a, Start(), ct);
                var done = new WorkoutEntry(Guid.NewGuid(), exercise.Id, 0, "",
                    [ExampleSet() with { Reps = 3, Done = true }]);
                await ApplyWorkoutAsync(a, Next(free, "finish", free.Data with { Entries = [done] }), ct);
                Assert.Equal(originalIds[3], (await ProgramAsync(a, view, ct)).Next!.Id);
            }
            Assert.Equal(originalIds[i], view.Next!.Id);
            var instant = DateTimeOffset.UtcNow.AddDays(i == 3 ? -1 : i - 14);
            var opened = await ApplyWorkoutAsync(a, Launch(view) with { OccurredAt = instant }, ct);
            var paused = await ApplyWorkoutAsync(a, Next(opened, "pause") with { OccurredAt = instant.AddMinutes(1) }, ct);
            Assert.Equal(originalIds[i], (await ProgramAsync(a, view, ct)).Next!.Id);
            var finish = Complete(paused) with { OccurredAt = instant.AddMinutes(2) };
            await ApplyWorkoutAsync(a, finish, ct);
            view = await ProgramAsync(a, view, ct);
            await ApplyWorkoutAsync(a, finish, ct);
            Assert.Equal(view.Revision, (await ProgramAsync(a, view, ct)).Revision);
        }
        Assert.Equal(5, view.Next!.Ordinal);
        Assert.Equal(view.Plan.Blocks[0].Days[0].Id, view.Next.DayId);
        Assert.DoesNotContain(view.Next.Id, originalIds);
        var skip = Edit(view, "skip", view.Next.Id);
        var skipped = await ApplyProgramAsync(a, skip, ct);
        var replay = await ApplyProgramAsync(a, skip, ct);
        Assert.Equal(6, skipped.Next!.Ordinal);
        Assert.Equal(skipped.Next.Id, replay.Next!.Id);
        Assert.Equal(skipped.Revision, replay.Revision);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FixedDaysKeepTheirOriginalIdentityAndAllowLateOfflineArrival() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var plan = ExamplePlan(exercise, days: 2);
            var start = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(10);
            static int Weekday(DateOnly date) => date.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)date.DayOfWeek;
            var block = plan.Blocks[0];
            var first = block.Days[0] with { Weekday = Weekday(start.AddDays(3)) };
            var second = block.Days[1] with { Weekday = Weekday(start) };
            block = block with { Days = [first, second], Weeks = [new(0, false), new(10, false)] };
            plan = plan with { Mode = "fixed", StartOn = start, Blocks = [block] };
            var view = await ApplyProgramAsync(a, Publish(plan), ct);
            var futureCopy = await ApplyProgramAsync(a, Edit(view, "copy"), ct);
            Assert.Equal(start, futureCopy.Plan.StartOn);
            Assert.Equal(new DateOnly?[] { start, start.AddDays(3), start.AddDays(7), start.AddDays(10) },
                view.Slots.Select(s => s.Date));
            Assert.Equal(second.Id, view.Next!.DayId);
            var target = view.Next.Id;
            using var duplicate = await SendProgramAsync(a, Edit(view, "move", target, start.AddDays(3)), ct);
            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            using var past = await SendProgramAsync(a, Edit(view, "move", target, start.AddDays(-12)), ct);
            Assert.Equal(HttpStatusCode.BadRequest, past.StatusCode);
            view = await ApplyProgramAsync(a, Edit(view, "move", target, start.AddDays(5)), ct);
            Assert.Equal(first.Id, view.Next!.DayId);
            var moved = Assert.Single(view.Slots, s => s.Id == target);
            Assert.Equal(start, moved.OriginalDate);
            Assert.Equal(start.AddDays(5), moved.Date);
            Assert.Equal(1, moved.Ordinal);
            var skip = view.Next.Id;
            view = await ApplyProgramAsync(a, Edit(view, "skip", skip), ct);
            Assert.Equal(target, view.Next!.Id);
            using var locked = await SendProgramAsync(a, Edit(view, "move", skip, start.AddDays(6)), ct);
            Assert.Equal(HttpStatusCode.Conflict, locked.StatusCode);
            var early = await ApplyWorkoutAsync(a, Launch(view), ct);
            await ApplyWorkoutAsync(a, Complete(early), ct);
            view = await ProgramAsync(a, view, ct);
            Assert.Equal(2, view.Next!.Week);
            var logged = Assert.Single(view.Slots, item => item.Id == target);
            Assert.Equal("done", logged.Status);
            Assert.Equal(start.AddDays(5), logged.Date);
            Assert.Equal(early.Id, logged.SessionId);

            var oldPlan = plan with { StartOn = start.AddDays(-28), TimeZone = "Asia/Irkutsk" };
            var old = await ApplyProgramAsync(a, Publish(oldPlan), ct);
            Assert.Null(old.Next);
            Assert.All(old.Slots, s => Assert.Equal("skipped", s.Status));
            var zone = TimeZoneInfo.FindSystemTimeZoneById(oldPlan.TimeZone);
            DateOnly Today() => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).DateTime);
            var earliest = Today();
            var refresh = await ApplyProgramAsync(a, Edit(old, "copy"), ct);
            Assert.InRange(refresh.Plan.StartOn, earliest, Today());
            Assert.All(refresh.Slots, slot => Assert.True(slot.Date >= refresh.Plan.StartOn));
            Assert.NotNull(refresh.Next);
            Assert.Equal("pending", refresh.Next.Status);
            Assert.Equal(oldPlan.StartOn, (await ProgramAsync(a, old, ct)).Plan.StartOn);
            var missed = old.Slots[0];
            using var overdue = await SendProgramAsync(a, Edit(old, "skip", missed.Id), ct);
            Assert.Equal(HttpStatusCode.Conflict, overdue.StatusCode);
            var recorded = new DateTimeOffset(oldPlan.StartOn.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
            var late = await ApplyWorkoutAsync(a, Launch(old, missed) with { OccurredAt = recorded }, ct);
            Assert.Equal(recorded, late.StartedAt);
            Assert.Equal(missed.Id, late.Plan!.Reference.SlotId);
        });

    private sealed class RejectFirstFinish : SaveChangesInterceptor
    {
        public bool Rejected { get; private set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (!Rejected && eventData.Context!.ChangeTracker.Entries<SessionRow>()
                .Any(entry => entry.Entity.Status == "completed"))
            {
                Rejected = true;
                throw new InvalidOperationException("Simulated failure saving Training after Programs.");
            }
            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FinishFailureRollsBackBothModuleWritesAndRetryIsSafe()
    {
        var interceptor = new RejectFirstFinish();
        return WithOwnersAsync(async (a, _, ct) =>
        {
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var program = await ApplyProgramAsync(a, Publish(ExamplePlan(exercise)), ct);
            var opened = await ApplyWorkoutAsync(a, Launch(program), ct);
            var before = await ProgramAsync(a, program, ct);
            var finish = Complete(opened);
            using var refused = await SendWorkoutAsync(a, finish, ct);
            Assert.Equal(HttpStatusCode.InternalServerError, refused.StatusCode);
            Assert.True(interceptor.Rejected);
            var after = await ProgramAsync(a, program, ct);
            Assert.Equal(before.Revision, after.Revision);
            Assert.Equal(before.Next, after.Next);
            var log = await LogAsync(a, ct);
            Assert.Equal(opened.Id, log.Active!.Id);
            Assert.Empty(log.History);
            var committed = await ApplyWorkoutAsync(a, finish, ct);
            Assert.Equal("completed", committed.Status);
            Assert.Equal(2, (await ProgramAsync(a, program, ct)).Next!.Ordinal);
            Assert.Single((await LogAsync(a, ct)).History);
        }, services => services.ConfigureDbContext<TrainingStore>(options => options.AddInterceptors(interceptor)));
    }
}
