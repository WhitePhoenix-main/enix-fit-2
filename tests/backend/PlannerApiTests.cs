using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Progression;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string PreviewPath = "/api/v1/engine/preview";

    private static PlannerRequest Proposal() => new("strength", "regular", 3, 45, "floating", 4, [],
        new(2026, 1, 1), "kg", "Asia/Irkutsk", "ru", null, ["barbell", "bench", "dumbbell"], [],
        [], [], [], null, 0, []);

    private static PlannerRequest Optimize(ProgramView program)
    {
        var plan = program.Plan;
        var days = plan.Blocks[0].Days;
        return Proposal() with
        {
            ProgramId = program.Id,
            BaseRevision = program.Revision,
            StartOn = plan.StartOn,
            TimeZone = plan.TimeZone,
            Unit = plan.Unit,
            Mode = plan.Mode,
            CycleDays = days.Length,
            Frequency = plan.Mode == "fixed" ? days.Length : 3,
            Weekdays = days.Select(day => day.Weekday).OfType<int>().Reverse().ToArray()
        };
    }

    private static async Task<HttpResponseMessage> SendPreviewAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, PreviewPath);
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = payload is string raw
            ? new StringContent(raw, Encoding.UTF8, "application/json")
            : JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        Assert.False(response.Headers.Contains("X-Operation-Id"));
        Assert.False(response.Headers.Contains("X-Applied-Revision"));
        return response;
    }

    private static async Task<PlannerPreview> PreviewAsync(LibraryOwner actor, PlannerRequest request,
        CancellationToken ct)
    {
        using var response = await SendPreviewAsync(actor, request, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadAsStringAsync(ct);
        Assert.DoesNotContain("private-note", json);
        var preview = JsonSerializer.Deserialize<PlannerPreview>(json, JsonSerializerOptions.Web)!;
        Assert.Equal(actor.Id, preview.UserId);
        Assert.Equal("ENIX-PLAN-02", preview.RuleVersion);
        Assert.Equal(preview.Draft == null, preview.Issues.Any(issue => issue.Blocking));
        return preview;
    }

    [Fact]
    public async Task PreviewContractRequiresAuthenticationActorCsrfAndAllFieldsIncludingNullableIds()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.PostAsJsonAsync(PreviewPath, Proposal(), ct);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var post = schema.RootElement.GetProperty("paths").GetProperty(PreviewPath).GetProperty("post");
        Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
        var headers = post.GetProperty("parameters").EnumerateArray().Where(param =>
            param.GetProperty("required").GetBoolean()).Select(param => param.GetProperty("name").GetString()).ToArray();
        Assert.Contains("X-CSRF-TOKEN", headers);
        Assert.Contains("X-Expected-Actor", headers);
        var body = post.GetProperty("requestBody");
        Assert.True(body.GetProperty("required").GetBoolean());
        Assert.EndsWith("/PlannerRequest", body.GetProperty("content").GetProperty("application/json")
            .GetProperty("schema").GetProperty("$ref").GetString());
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var name in new[] { "PlannerRequest", "PlannerPreview", "PlannerIssue", "PlannerPatch",
            "PlannerDay", "PlannerPick" })
        {
            var model = models.GetProperty(name);
            Assert.Equal(model.GetProperty("properties").EnumerateObject().Count(),
                model.GetProperty("required").GetArrayLength());
        }
        var input = models.GetProperty("PlannerRequest").GetProperty("properties");
        Assert.Equal("integer", input.GetProperty("weekdays").GetProperty("items").GetProperty("type").GetString());
        Assert.Equal("integer", input.GetProperty("minutes").GetProperty("type").GetString());
        Assert.Equal("date", input.GetProperty("startOn").GetProperty("format").GetString());
        foreach (var name in new[] { "goal", "experience", "mode", "unit", "locale" })
            Assert.True(input.GetProperty(name).GetProperty("enum").GetArrayLength() >= 2);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task PlannerRejectsAmbiguousAndOversizedInputBeforeAnyGeneration() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var input = Proposal();
            using var csrf = await SendPreviewAsync(a, input, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var actor = await SendPreviewAsync(a, input, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, actor.StatusCode);
            using var oversize = await SendPreviewAsync(a, new string(' ', 64 * 1024 + 1), ct);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, oversize.StatusCode);
            var valid = JsonSerializer.Serialize(input, JsonSerializerOptions.Web);
            var foreignId = Guid.NewGuid();
            foreach (var payload in new object[]
            {
                "null", "{", valid.Replace("\"gymId\":null,", ""), valid.Replace("\"programId\":null,", ""),
                "{\"userId\":null," + valid[1..], "{\"goal\":\"strength\"," + valid[1..],
                valid.Replace("\"minutes\":45", "\"minutes\":\"45\""),
                input with { Goal = "other" }, input with { Experience = "unknown" },
                input with { Frequency = 0 }, input with { Frequency = 8 },
                input with { Minutes = 9 }, input with { Minutes = 181 },
                input with { Unit = "kg/lb" }, input with { Locale = "fr" }, input with { TimeZone = "Mars/Test" },
                input with { StartOn = new(1969, 12, 31) }, input with { StartOn = new(9998, 1, 2) },
                input with { CycleDays = 0 }, input with { CycleDays = 8 }, input with { Mode = "unknown" },
                input with { Weekdays = [1] }, input with { Mode = "fixed", Weekdays = [1, 3, 5] },
                input with { Mode = "fixed", CycleDays = 3, Weekdays = [1, 2, 2] },
                input with { Mode = "fixed", CycleDays = 3, Weekdays = [0, 3, 5] },
                input with { Equipment = ["none"] }, input with { Equipment = ["bench", "bench"] },
                input with { Equipment = ["other"] }, input with { GymId = foreignId },
                input with { Priorities = ["abs", "back", "quads", "chest"] },
                input with { Priorities = ["abs", "abs"] }, input with { Priorities = [null!] },
                input with { PreferredIds = [foreignId, foreignId] }, input with { PreferredIds = null! },
                input with { ExcludedIds = Enumerable.Range(0, 101).Select(_ => Guid.NewGuid()).ToArray() },
                input with { ExcludedIds = [Guid.Empty] }, input with { ExcludedMovements = ["unknown"] },
                input with { ExcludedMovements = ["pull", "pull"] }, input with { BaseRevision = 1 },
                input with { ProgramId = foreignId }, input with { SelectedIds = ["forged"] },
                input with { ProgramId = foreignId, BaseRevision = 1, SelectedIds = ["x", "x"] },
                input with { ProgramId = foreignId, BaseRevision = 1, SelectedIds = [new string('x', 81)] },
                input with { ProgramId = foreignId, BaseRevision = 1,
                    SelectedIds = Enumerable.Range(0, 505).Select(n => n.ToString("D64")).ToArray() }
            })
            {
                using var bad = await SendPreviewAsync(a, payload, ct);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            }
            Assert.Empty(await ProgramsAsync(a, ct));
            Assert.Equal(0, (await EngineAsync(a, ct)).Revision);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task GenerationUsesOnlyCurrentOwnersExerciseGymAndHistoryWithoutPersistingAnything() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var custom = await a.SaveAsync<Exercise>("exercises",
                new NewExercise("private-note", "back", "cable", "pull", "total", "private-note"), ct);
            var gym = await a.SaveAsync<Gym>("gyms", new NewGym("private-note",
                [new GymItem("cable", "kg", [20, 25])]), ct);
            var input = Proposal() with
            {
                GymId = gym.Id,
                Equipment = [],
                Priorities = ["back"],
                PreferredIds = [custom.Id]
            };
            foreach (var other in new[]
            {
                input with { PreferredIds = [] },
                Proposal() with { PreferredIds = [custom.Id] },
                Proposal() with { ExcludedIds = [custom.Id] },
                Proposal() with { ExcludedIds = [Guid.NewGuid()] },
                input with { GymId = Guid.NewGuid(), PreferredIds = [] }
            })
            {
                using var inaccessible = await SendPreviewAsync(b, other, ct);
                Assert.Equal(HttpStatusCode.NotFound, inaccessible.StatusCode);
            }

            var before = await PreviewAsync(a, input, ct);
            Assert.NotNull(before.Draft);
            Assert.Equal(0, before.HistoryCount);
            Assert.Contains(before.Issues, issue => issue.Code == "noHistory");
            var completed = await LogWorkoutAsync(a, custom.Id, 25, new(2025, 1, 1, 0, 0, 0, TimeSpan.Zero), ct);
            var bench = (await b.ReadAsync(ct)).Exercises.Single(item => item.Media == "bench");
            await LogWorkoutAsync(b, bench.Id, 50, completed.StartedAt, ct);
            var after = await PreviewAsync(a, input, ct);
            Assert.NotNull(after.Draft);
            Assert.Equal(1, after.HistoryCount);
            Assert.Equal(4, after.Days.Length);
            Assert.All(after.Days, day => Assert.InRange(day.Seconds, 1, input.Minutes * 60));
            Assert.Contains(after.Days.SelectMany(day => day.Picks), pick => pick.ExerciseId == custom.Id &&
                pick.SessionIds.SequenceEqual([completed.Id]) && pick.Reasons.Contains("familiar"));
            Assert.Empty(after.Patches);
            Assert.Equal(JsonSerializer.Serialize(after), JsonSerializer.Serialize(await PreviewAsync(a, input, ct)));

            var conflict = await PreviewAsync(a, input with { ExcludedIds = [custom.Id] }, ct);
            Assert.Null(conflict.Draft);
            Assert.Contains(conflict.Issues, issue => issue.Blocking && issue.Code == "preferredExcluded");
            var allExcluded = await PreviewAsync(a, input with
            {
                PreferredIds = [],
                Priorities = [],
                ExcludedMovements = ["squat", "horizontalPush", "curl", "pull", "press", "hinge", "other",
                    "horizontalPull", "verticalPull"]
            }, ct);
            Assert.Null(allExcluded.Draft);
            Assert.Contains(allExcluded.Issues, issue => issue.Blocking && issue.Code == "noExercise");
            var changed = new NewGym("private-note", [new GymItem("bench", "kg", [])]);
            using var edit = new HttpRequestMessage(HttpMethod.Put, $"/api/v1/gyms/{gym.Id}")
            {
                Content = JsonContent.Create(changed)
            };
            edit.Headers.Add("X-CSRF-TOKEN", a.Csrf);
            using var saved = await a.Client.SendAsync(edit, ct);
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var expired = await PreviewAsync(a, input, ct);
            Assert.Null(expired.Draft);
            Assert.Contains(expired.Issues, issue => issue.Blocking && issue.Code == "preferredEquipment");
            Assert.Empty(await ProgramsAsync(a, ct));
            Assert.Equal(0, (await EngineAsync(a, ct)).Revision);
            Assert.Equal(completed.Revision, Assert.Single((await LogAsync(a, ct)).History).Revision);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task FixedDraftPublishesOnlyByExplicitProgramCommandAndCannotAlterTheScheduleInPreview() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var input = Proposal() with
            {
                Goal = "hypertrophy",
                Locale = "en",
                Unit = "lb",
                Mode = "fixed",
                StartOn = new(9998, 1, 1),
                Frequency = 2,
                Weekdays = [5, 1],
                CycleDays = 2,
                TimeZone = "UTC"
            };
            var mode = await ApplyEngineAsync(a, Mode(0), ct);
            var generated = await PreviewAsync(a, input, ct);
            Assert.Empty(await ProgramsAsync(a, ct));
            var draft = Assert.IsType<ProgramPlan>(generated.Draft);
            Assert.Equal("lb", draft.Unit);
            Assert.Equal(4, Assert.Single(draft.Blocks).Weeks.Length);
            Assert.All(draft.Blocks[0].Days.SelectMany(day => day.Items), item =>
            {
                Assert.Equal("manual", item.Strategy);
                Assert.All(item.Sets, goal =>
                {
                    Assert.Null(goal.Rir);
                    Assert.Null(goal.Rpe);
                    Assert.Null(goal.Weight);
                });
            });
            var program = await ApplyProgramAsync(a, Publish(draft), ct);
            var original = Optimize(program) with { Goal = input.Goal, Locale = input.Locale };
            var preview = await PreviewAsync(a, original, ct);
            Assert.Equal(JsonSerializer.Serialize(program.Plan), JsonSerializer.Serialize(preview.Draft));
            using var foreign = await SendPreviewAsync(b, original, ct);
            Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
            foreach (var forged in new[]
            {
                original with { StartOn = new(1970, 1, 1) }, original with { TimeZone = "Asia/Irkutsk" },
                original with { Unit = "kg" }, original with { Weekdays = [2, 4] },
                original with { CycleDays = 1, Frequency = 1, Weekdays = [5] },
                original with { Mode = "floating", Weekdays = [] },
                original with { SelectedIds = [new string('a', 64)] }
            })
            {
                using var bad = await SendPreviewAsync(a, forged, ct);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            }
            var changed = await ApplyProgramAsync(a, Edit(program, "skip", program.Next!.Id), ct);
            Assert.Equal(program.Version, changed.Version);
            using var stale = await SendPreviewAsync(a, original, ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            Assert.Equal(changed.Revision, (await ProgramAsync(a, program, ct)).Revision);
            Assert.Equal(JsonSerializer.Serialize(mode), JsonSerializer.Serialize(await EngineAsync(a, ct)));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task OptimizerRechecksTheChosenSubsetAcrossBlocksAndLeavesRejectedChangesUntouched() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var catalog = (await a.ReadAsync(ct)).Exercises;
            var bench = catalog.Single(item => item.Media == "bench");
            var first = ExamplePlan(bench);
            var other = ExamplePlan(catalog.Single(item => item.Media == "barbellCurl"), 2);
            var program = await ApplyProgramAsync(a, Publish(first with
            {
                Blocks = [first.Blocks[0], other.Blocks[0]]
            }), ct);
            var input = Optimize(program) with { ExcludedIds = [bench.Id] };
            var options = await PreviewAsync(a, input, ct);
            Assert.Null(options.Draft);
            var required = Assert.Single(options.Patches, patch => patch.Reason == "excluded");
            var optional = options.Patches.First(patch => patch.Reason == "targets");
            var partial = await PreviewAsync(a, input with { SelectedIds = [optional.Id] }, ct);
            Assert.Null(partial.Draft);
            Assert.Contains(partial.Issues, issue => issue.Blocking && issue.Code == "excluded");
            var chosen = await PreviewAsync(a, input with { SelectedIds = [required.Id] }, ct);
            var draft = Assert.IsType<ProgramPlan>(chosen.Draft);
            var replacement = draft.Blocks[0].Days[0].Items[0];
            Assert.NotEqual(bench.Id, replacement.ExerciseId);
            Assert.Equal(JsonSerializer.Serialize(required.After), JsonSerializer.Serialize(replacement));
            Assert.All(replacement.Sets, goal => Assert.Null(goal.Weight));
            Assert.Equal(JsonSerializer.Serialize(program.Plan.Blocks[1]), JsonSerializer.Serialize(draft.Blocks[1]));
            Assert.Equal(JsonSerializer.Serialize(program), JsonSerializer.Serialize(await ProgramAsync(a, program, ct)));

            var saved = await ApplyProgramAsync(a, Publish(draft, program), ct);
            Assert.Equal(program.Version + 1, saved.Version);
            Assert.Equal(program.Slots.Select(slot => slot.Id), saved.Slots.Select(slot => slot.Id));
            Assert.Equal(JsonSerializer.Serialize(draft), JsonSerializer.Serialize(saved.Plan));
            using var invalidated = await SendPreviewAsync(a, Optimize(saved) with { SelectedIds = [optional.Id] }, ct);
            Assert.Equal(HttpStatusCode.BadRequest, invalidated.StatusCode);
            using var problem = JsonDocument.Parse(await invalidated.Content.ReadAsStringAsync(ct));
            Assert.Equal("invalid_selection", problem.RootElement.GetProperty("code").GetString());
            Assert.Equal(saved.Revision, (await ProgramAsync(a, saved, ct)).Revision);
        });
}
