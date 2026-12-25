using System.Data.Common;
using System.Net;
using System.Text.Json;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static readonly string[] CoachDetailFields =
        ["userId", "linkId", "accessRevision", "workoutId", "revision", "assignmentId", "unit", "sets"];

    private static readonly string[] PerformedSetFields =
        ["exerciseId", "position", "setNumber", "kind", "side", "load", "weight", "reps"];

    private static string CoachSetsPath(Guid link, Guid workout, int revision, int accessRevision) =>
        $"{CoachPath}/links/{link}/workouts/{workout}/sets?revision={revision}&accessRevision={accessRevision}";

    private static void OnlyCoachFields(JsonElement json, params string[] expected) =>
        Assert.Equal(expected.Order(StringComparer.Ordinal).ToArray(),
            json.EnumerateObject().Select(field => field.Name).Order(StringComparer.Ordinal).ToArray());

    [Fact]
    public async Task R06_SetDetailsRequireSessionActorAndBothRevisions()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var browser = Browser(app);
        using var denied = await browser.GetAsync(CoachSetsPath(Guid.NewGuid(), Guid.NewGuid(), 2, 4), ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);

        using var document = JsonDocument.Parse(await browser.GetStringAsync("/openapi/v1.json", ct));
        var api = document.RootElement;
        var get = api.GetProperty("paths").GetProperty(CoachPath + "/links/{id}/workouts/{workoutId}/sets")
            .GetProperty("get");
        Assert.True(get.GetProperty("security")[0].TryGetProperty("Session", out _));
        foreach (var (name, location) in new[]
        {
            ("X-Expected-Actor", "header"), ("revision", "query"), ("accessRevision", "query")
        })
        {
            var parameter = Assert.Single(get.GetProperty("parameters").EnumerateArray(),
                p => p.GetProperty("name").GetString() == name);
            Assert.Equal(location, parameter.GetProperty("in").GetString());
            Assert.True(parameter.GetProperty("required").GetBoolean());
        }
        var schemas = api.GetProperty("components").GetProperty("schemas");
        OnlyCoachFields(schemas.GetProperty("CoachSetDetails").GetProperty("properties"), CoachDetailFields);
        OnlyCoachFields(schemas.GetProperty("CoachPerformedSet").GetProperty("properties"), PerformedSetFields);
        var command = schemas.GetProperty("CoachCommand");
        Assert.True(command.GetProperty("properties").TryGetProperty("setDetails", out _));
        Assert.DoesNotContain(command.GetProperty("required").EnumerateArray(), p => p.GetString() == "setDetails");
    }

    private static CoachCommand SetConsent(int revision, Guid link, bool? details, bool results = true) =>
        CoachAction(revision, "permissions", link) with { Results = results, Feedback = false, SetDetails = details };

    private static async Task<CoachBook> ConsentAsync(LibraryOwner client, Guid link, bool details,
        CancellationToken ct) =>
        await ApplyCoachAsync(client, SetConsent((await CoachBookAsync(client, ct)).Revision, link, details), ct);

    private static async Task<HttpResponseMessage> ReadSetsAsync(LibraryOwner actor, Guid link, WorkoutSession workout,
        int accessRevision, CancellationToken ct, Guid? expected = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get,
            CoachSetsPath(link, workout.Id, workout.Revision, accessRevision));
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task HiddenSetsAsync(LibraryOwner actor, Guid link, WorkoutSession workout,
        int accessRevision, CancellationToken ct)
    {
        using var denied = await ReadSetsAsync(actor, link, workout, accessRevision, ct);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        var text = await denied.Content.ReadAsStringAsync(ct);
        foreach (var field in new[] { "sets", "weight", "reps", "assignmentId", "exerciseId" })
            Assert.DoesNotContain($"\"{field}\"", text);
        Assert.DoesNotContain(workout.Id.ToString(), text);
    }

    private static async Task<CoachPerformedSet[]> VisibleSetsAsync(LibraryOwner coach, Guid link,
        Guid assignment, WorkoutSession workout, int accessRevision, CancellationToken ct)
    {
        using var response = await ReadSetsAsync(coach, link, workout, accessRevision, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var root = json.RootElement;
        // Inspect the wire format before deserializing. A typed client would discard extra fields.
        OnlyCoachFields(root, CoachDetailFields);
        foreach (var row in root.GetProperty("sets").EnumerateArray()) OnlyCoachFields(row, PerformedSetFields);
        var data = root.Deserialize<CoachSetDetails>(JsonSerializerOptions.Web)!;
        Assert.Equal(coach.Id, data.UserId);
        Assert.Equal(link, data.LinkId);
        Assert.Equal(accessRevision, data.AccessRevision);
        Assert.Equal(assignment, data.AssignmentId);
        Assert.Equal(workout.Id, data.WorkoutId);
        Assert.Equal(workout.Revision, data.Revision);
        Assert.Equal(workout.Unit, data.Unit);
        Assert.NotEmpty(data.Sets);
        return data.Sets;
    }

    private static async Task SummaryOnlyAsync(LibraryOwner coach, LibraryOwner client, Guid link, bool allowed,
        CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, CoachPath);
        request.Headers.Add("X-Expected-Actor", coach.Id.ToString());
        using var book = await coach.Client.SendAsync(request, ct);
        using var room = await GetCoachRoomAsync(coach, link, ct);
        foreach (var response in new[] { book, room })
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            var text = await response.Content.ReadAsStringAsync(ct);
            Assert.DoesNotContain("PRIVATE_R06", text);
            Assert.DoesNotContain(client.Id.ToString(), text);
            using var wire = JsonDocument.Parse(text);
            var root = wire.RootElement;
            if (response == book)
            {
                OnlyCoachFields(root, "userId", "revision", "invite", "links", "notices");
                foreach (var notice in root.GetProperty("notices").EnumerateArray())
                    OnlyCoachFields(notice, "id", "linkId", "kind", "at", "seen");
            }
            else
            {
                OnlyCoachFields(root, "userId", "revision", "link", "assignments", "workouts", "messages",
                    "upcoming", "proposals");
                foreach (var workout in root.GetProperty("workouts").EnumerateArray())
                    OnlyCoachFields(workout, "id", "assignmentId", "revision", "date", "unit", "plannedSets",
                        "completedSets", "reps");
            }
            var relation = response == book
                ? root.GetProperty("links").EnumerateArray().Single(l => l.GetProperty("id").GetGuid() == link)
                : root.GetProperty("link");
            Assert.Equal(allowed, relation.TryGetProperty("setDetails", out var flag) && flag.GetBoolean());
        }
    }

    private static async Task<(CoachAssignment Assignment, ProgramView Copy)> SetAssignmentAsync(LibraryOwner coach,
        LibraryOwner client, Guid link, ProgramPlan plan, CancellationToken ct)
    {
        var program = await ApplyProgramAsync(coach, Publish(plan), ct);
        var assignment = await AssignCoachAsync(coach, client, link, program.Id, program.Version, ct);
        return (assignment, Assert.Single(await ProgramsAsync(client, ct), p => p.Id == assignment.CopyId));
    }

    private static WorkoutCommand RecordLifts(WorkoutSession session, decimal weight, string action = "finish")
    {
        var entry = Assert.Single(session.Data.Entries);
        var sets = entry.Sets.Select(set => set with
        {
            Done = true, Reps = 8, Weight = weight, Notes = "PRIVATE_R06_SET", Rir = 2m, Rpe = 8m
        }).ToArray();
        return Next(session, action, session.Data with
        {
            Title = "PRIVATE_R06_TITLE", Notes = "PRIVATE_R06_SESSION", Recovery = 2,
            Entries = [entry with { Notes = "PRIVATE_R06_ENTRY", Sets = sets }]
        });
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_OnlyAnAcceptedClientCanGrantDetailsAndAnOldRetryCannotRestoreConsent() =>
        WithCoachOwnersAsync(async (coach, client, outsider, ct) =>
        {
            var code = NewInviteCode();
            await ApplyCoachAsync(coach, CoachInviteAction(0, code), ct);
            var claim = CoachClaimAction(0, code) with { Results = true };
            foreach (var value in new[] { true, false })
                await RejectCoachAsync(client, claim with { SetDetails = value }, ct,
                    HttpStatusCode.BadRequest, "invalid_request");
            var pending = await ApplyCoachAsync(client, claim, ct);
            var link = Assert.Single(pending.Links);
            Assert.False(link.SetDetails);
            await RejectCoachAsync(client, SetConsent(pending.Revision, link.Id, true), ct);
            await CoachActionAsync(coach, "accept", link.Id, ct);
            var initial = await CoachRoomAsync(coach, link.Id, ct);
            Assert.True(initial.Link.Results);
            Assert.False(initial.Link.SetDetails);
            var grant = SetConsent((await CoachBookAsync(client, ct)).Revision, link.Id, true);
            await RejectCoachAsync(coach, grant with { BaseRevision = initial.Revision }, ct);
            await RejectCoachAsync(outsider, grant with { BaseRevision = 0 }, ct);
            await RejectCoachAsync(client, grant with { Results = false }, ct,
                HttpStatusCode.BadRequest, "invalid_request");
            await RejectCoachAsync(client, CoachAction(grant.BaseRevision, "revoke", link.Id) with
            {
                SetDetails = true
            }, ct, HttpStatusCode.BadRequest, "invalid_request");
            var raw = JsonSerializer.Serialize(grant, JsonSerializerOptions.Web);
            foreach (var invalid in new[] { "\"true\"", "1", "true,\"setDetails\":false" })
                await RejectCoachAsync(client, raw.Replace("\"setDetails\":true", "\"setDetails\":" + invalid), ct,
                    HttpStatusCode.BadRequest, "invalid_request");

            var accepted = await ApplyCoachAsync(client, grant, ct);
            Assert.True(Assert.Single(accepted.Links).SetDetails);
            var enabled = await CoachRoomAsync(coach, link.Id, ct);
            Assert.True(enabled.Link.SetDetails);
            Assert.False(enabled.Link.Feedback);
            Assert.True(enabled.Revision > initial.Revision);
            await RejectCoachAsync(client, grant with { SetDetails = false }, ct,
                HttpStatusCode.Conflict, "operation_reused");

            // A pre-R06 client sends the old permission shape with no setDetails property.
            var legacy = SetConsent(accepted.Revision, link.Id, null);
            Assert.DoesNotContain("setDetails", JsonSerializer.Serialize(legacy, JsonSerializerOptions.Web));
            var limited = await ApplyCoachAsync(client, legacy, ct);
            Assert.False(Assert.Single(limited.Links).SetDetails);
            var retry = await ApplyCoachAsync(client, grant, ct, applied: accepted.Revision);
            Assert.Equal(limited.Revision, retry.Revision);
            Assert.False(Assert.Single(retry.Links).SetDetails);
            await RejectCoachAsync(client, grant with { OperationId = Guid.NewGuid() }, ct,
                HttpStatusCode.Conflict, "stale_revision");
            var restored = await ConsentAsync(client, link.Id, true, ct);
            var removed = await ApplyCoachAsync(client,
                SetConsent(restored.Revision, link.Id, null, results: false), ct);
            Assert.False(Assert.Single(removed.Links).SetDetails);
            await ApplyCoachAsync(client, SetConsent(removed.Revision, link.Id, null), ct);
            var summary = await CoachRoomAsync(coach, link.Id, ct);
            Assert.True(summary.Link.Results);
            Assert.False(summary.Link.SetDetails);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_DetailsDistinguishThreeSetsAtFortyAndSixtyAndRequireBothCurrentRevisions() =>
        WithCoachOwnersAsync(async (coach, client, outsider, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct, feedback: false);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var plan = ExamplePlan(exercise, days: 2);
            foreach (var day in plan.Blocks[0].Days)
            {
                var item = day.Items[0];
                var goal = item.Sets[0];
                day.Items[0] = item with
                {
                    Sets = [goal, goal with { Id = Guid.NewGuid() }, goal with { Id = Guid.NewGuid() }]
                };
            }
            var (assignment, copy) = await SetAssignmentAsync(coach, client, link, plan, ct);
            var first = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var forty = await ApplyWorkoutAsync(client, RecordLifts(first, 40m), ct);
            var second = await ApplyWorkoutAsync(client, Launch(await ProgramAsync(client, copy, ct)), ct);
            var sixty = await ApplyWorkoutAsync(client, RecordLifts(second, 60m), ct);
            var summary = await CoachRoomAsync(coach, link, ct);
            Assert.False(summary.Link.SetDetails);
            Assert.Equal(2, summary.Workouts.Length);
            Assert.All(summary.Workouts, workout =>
            {
                Assert.Equal(3, workout.CompletedSets);
                Assert.Equal(24, workout.Reps);
            });
            await SummaryOnlyAsync(coach, client, link, false, ct);
            await HiddenSetsAsync(coach, link, forty, summary.Revision, ct);
            await ConsentAsync(client, link, true, ct);
            var enabled = await CoachRoomAsync(coach, link, ct);
            Assert.Equal(summary.Workouts, enabled.Workouts);
            await SummaryOnlyAsync(coach, client, link, true, ct);
            var revision = enabled.Revision;
            await HiddenSetsAsync(coach, link, forty, summary.Revision, ct);
            await HiddenSetsAsync(coach, link, forty, revision + 1, ct);
            await HiddenSetsAsync(coach, link, forty with { Revision = forty.Revision + 1 }, revision, ct);
            await HiddenSetsAsync(coach, link, forty with { Id = Guid.NewGuid() }, revision, ct);
            await HiddenSetsAsync(coach, Guid.NewGuid(), forty, revision, ct);
            await HiddenSetsAsync(client, link, forty, (await CoachBookAsync(client, ct)).Revision, ct);
            await HiddenSetsAsync(outsider, link, forty, revision, ct);
            using var wrong = await ReadSetsAsync(coach, link, forty, revision, ct, client.Id);
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
            using var missing = await coach.Client.GetAsync(
                CoachSetsPath(link, forty.Id, forty.Revision, revision), ct);
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

            foreach (var (workout, weight) in new[] { (forty, 40m), (sixty, 60m) })
            {
                var rows = await VisibleSetsAsync(coach, link, assignment.Id, workout, revision, ct);
                Assert.Equal(Enumerable.Range(1, 3).Select(i =>
                    new CoachPerformedSet(exercise.Id, 1, i, "work", "both", "total", weight, 8)).ToArray(), rows);
            }
            var edited = await ApplyWorkoutAsync(client, RecordLifts(forty, 42.125m, "revise"), ct);
            var current = (await CoachBookAsync(coach, ct)).Revision;
            await HiddenSetsAsync(coach, link, forty, current, ct);
            var corrected = await VisibleSetsAsync(coach, link, assignment.Id, edited, current, ct);
            Assert.All(corrected, set => Assert.Equal(42.125m, set.Weight));

            await ConsentAsync(client, link, false, ct);
            var restricted = await CoachRoomAsync(coach, link, ct);
            Assert.True(restricted.Link.Results);
            Assert.False(restricted.Link.SetDetails);
            await HiddenSetsAsync(coach, link, edited, current, ct);
            await HiddenSetsAsync(coach, link, edited, restricted.Revision, ct);
            await ConsentAsync(client, link, true, ct);
            var latest = (await CoachBookAsync(coach, ct)).Revision;
            await HiddenSetsAsync(coach, link, edited, current, ct);
            await VisibleSetsAsync(coach, link, assignment.Id, edited, latest, ct);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_ProjectionUsesPlanOrderAndExactGoalWithinItsPositionIncludingAllowedAlternatives() =>
        WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            await ConsentAsync(client, link, true, ct);
            var catalog = (await coach.ReadAsync(ct)).Exercises;
            var main = catalog.First(e => e.Load == "total");
            var pair = catalog.First(e => e.Load == "perDumbbell");
            var body = catalog.First(e => e.Load == "bodyweight");
            var plan = ExamplePlan(main, alternative: pair.Id) with { Unit = "lb" };
            var day = plan.Blocks[0].Days[0];
            var item = day.Items[0];
            var goal = item.Sets[0];
            var goals = Enumerable.Range(1, 8).Select(i => goal with
            {
                Id = Guid.NewGuid(), Kind = i == 1 ? "warmup" : "work"
            }).ToArray();
            plan.Blocks[0].Days[0] = day with
            {
                Items = [item with { Sets = goals }, item with { Id = Guid.NewGuid(), AlternativeId = body.Id }]
            };
            var (assignment, copy) = await SetAssignmentAsync(coach, client, link, plan, ct);
            var active = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var revision = (await CoachBookAsync(coach, ct)).Revision;
            var first = active.Data.Entries[0];
            var second = active.Data.Entries[1];
            var sets = first.Sets;
            var added = ExampleSet() with { Done = true, Reps = 99, Weight = 71.999m, Notes = "PRIVATE_R06_ADDED" };
            // Same exercise and an assigned set ID alone grant nothing on a different entry.
            var extra = first with { Id = Guid.NewGuid(), Sets = [added with { Id = sets[7].Id }] };
            var dumbbells = first with
            {
                ExerciseId = pair.Id,
                Notes = "PRIVATE_R06_DUMBBELLS",
                Sets =
                [
                    added,
                    sets[2] with { Done = true, Side = "right", Weight = 12.375m, Reps = 7 },
                    sets[0] with { Done = true, Side = "left", Weight = 0m, Reps = 3 },
                    sets[1] with { Skipped = true, Notes = "PRIVATE_R06_SKIPPED" },
                    sets[3] with { Done = true, Kind = "warmup" },
                    sets[4] with
                    {
                        Done = true, Weight = null, Reps = null, Structure = "drop",
                        Segments = [new(10m, 4, 0), new(5m, 3, 10)]
                    },
                    sets[5] with { Done = true, Weight = null, Reps = null, DurationSeconds = 30 },
                    sets[6] with { Done = true, Weight = 5.125m, Reps = null, DurationSeconds = 40 }
                ]
            };
            var free = second with
            {
                ExerciseId = body.Id,
                Sets = [second.Sets[0] with { Done = true, Reps = 12, Weight = null }]
            };
            var data = active.Data with { Entries = [extra, free, dumbbells], Recovery = 3, Notes = "PRIVATE_R06" };
            var draft = await ApplyWorkoutAsync(client, Next(active, "save", data with { Recovery = null }), ct);
            await HiddenSetsAsync(coach, link, draft, revision, ct);
            var completed = await ApplyWorkoutAsync(client, Next(draft, "finish", data), ct);
            Assert.Equal("lb", completed.Unit);
            var visible = await VisibleSetsAsync(coach, link, assignment.Id, completed, revision, ct);
            Assert.Collection(visible,
                row => Assert.Equal(new CoachPerformedSet(pair.Id, 1, 1, "warmup", "left", pair.Load, 0m, 3), row),
                row => Assert.Equal(new CoachPerformedSet(pair.Id, 1, 3, "work", "right", pair.Load, 12.375m, 7), row),
                row => Assert.Equal(new CoachPerformedSet(pair.Id, 1, 7, "work", "both", pair.Load, 5.125m, null), row),
                row => Assert.Equal(new CoachPerformedSet(body.Id, 2, 1, "work", "both", body.Load, null, 12), row));
            await SummaryOnlyAsync(coach, client, link, true, ct);

            var personal = await client.SaveAsync<Exercise>("exercises",
                new NewExercise("PRIVATE_R06_MOVEMENT", "back", "machine", "pull", "total", ""), ct);
            // Keep real goal IDs, but substitute a personal exercise and move another goal across positions.
            var unauthorized = first with { ExerciseId = personal.Id, Sets = [sets[0] with { Done = true }] };
            var wrongItem = second with { Sets = [sets[2] with { Done = true }, added] };
            var revised = await ApplyWorkoutAsync(client, Next(completed, "revise",
                data with { Entries = [unauthorized, wrongItem, extra] }), ct);
            await HiddenSetsAsync(coach, link, revised, revision, ct);
            await HiddenSetsAsync(coach, link, completed, revision, ct);
            await SummaryOnlyAsync(coach, client, link, true, ct);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_EvenTwoAuthorizedCoachesOfTheSameClientOnlySeeTheirOwnManagedAssignments() =>
        WithCoachOwnersAsync(async (coach, client, other, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var second = await ConnectCoachAsync(other, client, ct);
            await ConsentAsync(client, link, true, ct);
            await ConsentAsync(client, second, true, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var (assignment, copy) = await SetAssignmentAsync(coach, client, link, ExamplePlan(exercise), ct);
            var (theirAssignment, theirCopy) = await SetAssignmentAsync(other, client, second,
                ExamplePlan(exercise), ct);
            var first = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var mine = await ApplyWorkoutAsync(client, RecordLifts(first, 40m), ct);
            var next = await ApplyWorkoutAsync(client, Launch(theirCopy), ct);
            var theirs = await ApplyWorkoutAsync(client, RecordLifts(next, 60m), ct);
            var revision = (await CoachBookAsync(coach, ct)).Revision;
            var theirRevision = (await CoachBookAsync(other, ct)).Revision;
            await VisibleSetsAsync(coach, link, assignment.Id, mine, revision, ct);
            await VisibleSetsAsync(other, second, theirAssignment.Id, theirs, theirRevision, ct);
            await HiddenSetsAsync(coach, link, theirs, revision, ct);
            await HiddenSetsAsync(other, second, mine, theirRevision, ct);
            await HiddenSetsAsync(other, link, mine, theirRevision, ct);
            await HiddenSetsAsync(coach, second, theirs, revision, ct);

            // Identical movement, entry and set IDs do not authorize a standalone session.
            var free = await ApplyWorkoutAsync(client, Start(), ct);
            var personal = await ApplyWorkoutAsync(client, Next(free, "finish", mine.Data), ct);
            await HiddenSetsAsync(coach, link, personal, revision, ct);
            await HiddenSetsAsync(other, second, personal, theirRevision, ct);
            var current = await ProgramAsync(client, copy, ct);
            var manual = await ApplyProgramAsync(client, Publish(current.Plan, current), ct);
            Assert.True(manual.Version > copy.Version);
            var own = await ApplyWorkoutAsync(client, Launch(manual), ct);
            var privateResult = await ApplyWorkoutAsync(client, RecordLifts(own, 73m), ct);
            var latest = (await CoachBookAsync(coach, ct)).Revision;
            await HiddenSetsAsync(coach, link, privateResult, latest, ct);
            await VisibleSetsAsync(coach, link, assignment.Id, mine, latest, ct);

            await CoachActionAsync(client, "revoke", link, ct);
            await HiddenSetsAsync(coach, link, mine, latest, ct);
            await HiddenSetsAsync(coach, link, mine, (await CoachBookAsync(coach, ct)).Revision, ct);
            var fresh = await ConnectCoachAsync(coach, client, ct);
            Assert.NotEqual(link, fresh);
            await ConsentAsync(client, fresh, true, ct);
            await HiddenSetsAsync(coach, fresh, mine, (await CoachBookAsync(coach, ct)).Revision, ct);
            await VisibleSetsAsync(other, second, theirAssignment.Id, theirs,
                (await CoachBookAsync(other, ct)).Revision, ct);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_TierLossDoesNotExposeSetDetailsOrPreventClientRevocation() =>
        WithPrivacyAsync(async (fixture, ct) =>
        {
            var coach = fixture.Owner;
            var client = fixture.Peer;
            await SimulateTierAsync(fixture.App, coach.Id, "trainer");
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var (assignment, copy) = await SetAssignmentAsync(coach, client, link, ExamplePlan(exercise), ct);
            var active = await ApplyWorkoutAsync(client, Launch(copy), ct);
            var completed = await ApplyWorkoutAsync(client, RecordLifts(active, 55m), ct);
            await ConsentAsync(client, link, true, ct);
            var revision = (await CoachBookAsync(coach, ct)).Revision;
            await VisibleSetsAsync(coach, link, assignment.Id, completed, revision, ct);

            foreach (var tier in new[] { "pro", "free" })
            {
                await SimulateTierAsync(fixture.App, coach.Id, tier);
                await FeatureDeniedAsync(GetCoachRoomAsync(coach, link, ct), ct);
                var restricted = await CoachBookAsync(coach, ct);
                Assert.False(Assert.Single(restricted.Links).SetDetails);
                await HiddenSetsAsync(coach, link, completed, revision, ct);
                await HiddenSetsAsync(coach, link, completed, restricted.Revision, ct);
            }
            await ConsentAsync(client, link, false, ct);
            await SimulateTierAsync(fixture.App, coach.Id, "trainer");
            var restored = await CoachRoomAsync(coach, link, ct);
            Assert.True(restored.Link.Results);
            Assert.False(restored.Link.SetDetails);
            Assert.Equal(completed.Id, Assert.Single(restored.Workouts).Id);
            await HiddenSetsAsync(coach, link, completed, restored.Revision, ct);
            Assert.Equal(completed.Id, Assert.Single((await LogAsync(client, ct)).History).Id);
        }, realBilling: true);

    private sealed class PausedSetProjection(ICoachWorkouts inner, TaskCompletionSource<bool> projected,
        TaskCompletionSource release) : ICoachWorkouts
    {
        public Task<CoachWorkout[]> ReadAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, bool write,
            CancellationToken token) => inner.ReadAsync(tx, owner, plans, write, token);

        public async Task<CoachFacts?> ReadSetsAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans,
            Guid workoutId, int revision, CancellationToken token)
        {
            var facts = await inner.ReadSetsAsync(tx, owner, plans, workoutId, revision, token);
            projected.TrySetResult(facts is { Sets.Length: > 0 });
            await release.Task.WaitAsync(TimeSpan.FromSeconds(15), token);
            return facts;
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task R06_RevocationDuringAnAuthorizedReadSuppressesTheInFlightResponse()
    {
        var projected = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        return WithCoachOwnersAsync(async (coach, client, _, ct) =>
        {
            var link = await ConnectCoachAsync(coach, client, ct);
            var exercise = (await coach.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var assigned = await SetAssignmentAsync(coach, client, link, ExamplePlan(exercise), ct);
            var active = await ApplyWorkoutAsync(client, Launch(assigned.Copy), ct);
            var done = await ApplyWorkoutAsync(client, RecordLifts(active, 60m), ct);
            await ConsentAsync(client, link, true, ct);
            var revision = (await CoachBookAsync(coach, ct)).Revision;
            var pending = HiddenSetsAsync(coach, link, done, revision, ct);
            try
            {
                // Real PostgreSQL has returned rows, but no HTTP response has been sent yet.
                Assert.True(await projected.Task.WaitAsync(TimeSpan.FromSeconds(15), ct));
                await ConsentAsync(client, link, false, ct);
            }
            finally
            {
                release.TrySetResult();
            }
            await pending;
            await HiddenSetsAsync(coach, link, done, (await CoachBookAsync(coach, ct)).Revision, ct);
        }, services => services.AddScoped<ICoachWorkouts>(provider =>
            new PausedSetProjection(ActivatorUtilities.CreateInstance<CoachPlanWorkouts>(provider),
                projected, release)));
    }
}
