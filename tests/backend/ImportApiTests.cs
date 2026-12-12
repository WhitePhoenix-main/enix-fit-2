using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Exercises;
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
    private const string ImportPath = "/api/v1/training/import/";
    private const string FitRows = ImportTests.Fit + "\n2025-01-01,Press,Chest,,100,8,,,,private-note,wr\n" +
        "2025-01-01,Press,Chest,45,,7,,,,@formula,wr";

    private static async Task<HttpResponseMessage> SendImportAsync(LibraryOwner actor, object payload,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        var path = ImportPath + (payload is ImportCommit ? "commit" : "preview");
        using var request = new HttpRequestMessage(HttpMethod.Post, path);
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
        request.Content = payload is string raw ? new StringContent(raw, Encoding.UTF8, "application/json")
            : JsonContent.Create(payload);
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<ImportReport> ReadImportAsync(LibraryOwner actor, object payload, CancellationToken ct)
    {
        using var response = await SendImportAsync(actor, payload, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync(ct);
        Assert.DoesNotContain("private-note", body);
        var report = JsonSerializer.Deserialize<ImportReport>(body, JsonSerializerOptions.Web)!;
        Assert.Equal(actor.Id, report.UserId);
        Assert.Equal(64, report.PreviewId.Length);
        return report;
    }

    private static async Task RejectImportAsync(LibraryOwner actor, object payload, CancellationToken ct,
        HttpStatusCode expected, string code)
    {
        using var response = await SendImportAsync(actor, payload, ct);
        Assert.Equal(expected, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync(ct);
        Assert.DoesNotContain("private-note", body);
        using var json = JsonDocument.Parse(body);
        Assert.Equal(code, json.RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task HistoryTransferRequiresAuthenticationAndPreservesLegacyClients()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        foreach (var route in new[] { "preview", "commit" })
        {
            var path = ImportPath + route;
            using var denied = await client.PostAsJsonAsync(path, new { }, ct);
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            var post = schema.RootElement.GetProperty("paths").GetProperty(path).GetProperty("post");
            Assert.True(post.GetProperty("security")[0].TryGetProperty("Session", out _));
            Assert.True(post.GetProperty("responses").TryGetProperty("400", out _));
            var fields = post.GetProperty("parameters").EnumerateArray().Where(p => p.GetProperty("required").GetBoolean())
                .Select(p => p.GetProperty("name").GetString()).ToArray();
            Assert.Contains("X-CSRF-TOKEN", fields);
            Assert.Contains("X-Expected-Actor", fields);
        }
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        Assert.DoesNotContain(models.GetProperty("WorkoutSession").GetProperty("required").EnumerateArray(),
            prop => prop.GetString() == "importSource");
        Assert.False(models.GetProperty("WorkoutCommand").GetProperty("properties").TryGetProperty("importSource", out _));
        foreach (var name in new[] { "ImportRequest", "ImportCommit", "ImportMapping", "ImportReport",
            "ImportIssue", "ImportSet", "ImportWorkout" })
        {
            var model = models.GetProperty(name);
            Assert.Equal(model.GetProperty("properties").EnumerateObject().Count(),
                model.GetProperty("required").GetArrayLength());
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ImportRejectsMalformedRequestsAndNeverUsesAnotherOwnersMovements() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var personal = await a.SaveAsync<Exercise>("exercises",
                new NewExercise("Private name", "back", "machine", "pull", "total", ""), ct);
            var input = new ImportRequest(FitRows, "Asia/Irkutsk", "kg", [new("Press", personal.Id)]);
            var report = await ReadImportAsync(a, input, ct);
            Assert.Equal("ready", Assert.Single(report.Workouts).Status);
            var command = new ImportCommit(Guid.NewGuid(), report.PreviewId, input);
            foreach (var body in new object[] { input, command })
            {
                using var foreign = await SendImportAsync(a, body, ct, b.Id);
                Assert.Equal(HttpStatusCode.Forbidden, foreign.StatusCode);
                using var noCsrf = await SendImportAsync(a, body, ct, csrf: false);
                Assert.Equal(HttpStatusCode.Forbidden, noCsrf.StatusCode);
            }
            var unavailable = await ReadImportAsync(b, input, ct);
            Assert.NotEqual(report.PreviewId, unavailable.PreviewId);
            Assert.DoesNotContain("Private name", JsonSerializer.Serialize(unavailable));
            Assert.Contains(unavailable.Issues, i => i.Code == "exercise");
            await RejectImportAsync(b, command, ct, HttpStatusCode.Conflict, "stale_preview");
            foreach (var invalid in new object[]
            {
                input with { Unit = "kg-extra" },
                input with { TimeZone = "America" },
                input with { Mappings = [new("Press", Guid.Empty)] },
                input with { Mappings = [new("Hidden", personal.Id)] },
                input with { Mappings = [.. input.Mappings, .. input.Mappings] },
                command with { PreviewId = "" },
                command with { OperationId = Guid.Empty },
                "{\"csv\":\"a\",\"csv\":\"b\",\"timeZone\":\"UTC\",\"unit\":\"kg\",\"mappings\":[]}",
                new { input.Csv, input.TimeZone, input.Unit, input.Mappings, ownerId = a.Id }
            })
                await RejectImportAsync(a, invalid, ct, HttpStatusCode.BadRequest, "invalid_request");
            await RejectImportAsync(a, input with { Csv = "name,date\n1,2" }, ct, HttpStatusCode.BadRequest, "unknown_format");
            await RejectImportAsync(a, input with { Csv = FitRows + "\"" }, ct, HttpStatusCode.BadRequest, "invalid_csv");
            await RejectImportAsync(a, input with { Csv = new string('a', 1_048_577) }, ct,
                HttpStatusCode.RequestEntityTooLarge, "payload_too_large");
            Assert.Empty((await LogAsync(a, ct)).History);
            Assert.Empty((await LogAsync(b, ct)).History);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task I01_I02_ImportIsAtomicPerWorkoutReplaysAfterRevisionAndPreservesActiveSession() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var active = await ApplyWorkoutAsync(a, Start(), ct);
            var catalog = (await a.ReadAsync(ct)).Exercises;
            var press = catalog.First(e => e.Load == "total");
            var other = catalog.First(e => e.Load == "total" && e.Id != press.Id);
            const string mixed = FitRows + "\n2025-01-02,Press,Chest,40,,7,,,,,wr\n" +
                "2025-01-02,Press,Chest,invalid,,7,,,,,wr";
            var initial = new ImportRequest(mixed, "Asia/Irkutsk", "kg", []);
            var selection = await ReadImportAsync(a, initial, ct);
            Assert.Equal("Press", Assert.Single(selection.Movements));
            Assert.All(selection.Workouts, w => Assert.Equal("invalid", w.Status));
            Assert.Contains(selection.Issues, i => i.Code == "unmapped");
            var input = initial with { Mappings = [new("Press", press.Id)] };
            var report = await ReadImportAsync(a, input, ct);
            Assert.NotEqual(selection.PreviewId, report.PreviewId);
            Assert.Equal(report.PreviewId, (await ReadImportAsync(a, input, ct)).PreviewId);
            Assert.Equal(new[] { "ready", "invalid" }, report.Workouts.Select(w => w.Status));
            Assert.Contains(new ImportIssue(5, "number"), report.Issues);
            Assert.Empty((await LogAsync(a, ct)).History);
            var command = new ImportCommit(Guid.NewGuid(), report.PreviewId, input);
            await RejectImportAsync(a, command with { Input = input with { Unit = "lb" } }, ct,
                HttpStatusCode.Conflict, "stale_preview");
            await RejectImportAsync(b, command, ct, HttpStatusCode.Conflict, "stale_preview");
            var responses = await Task.WhenAll(ReadImportAsync(a, command, ct), ReadImportAsync(a, command, ct));
            var committed = responses[0];
            Assert.Equal(JsonSerializer.Serialize(committed), JsonSerializer.Serialize(responses[1]));
            Assert.Equal(new[] { "imported", "invalid" }, committed.Workouts.Select(w => w.Status));
            Assert.Equal(report.PreviewId, committed.PreviewId);
            await RejectImportAsync(a, command with { Input = input with { Unit = "lb" } }, ct,
                HttpStatusCode.Conflict, "operation_reused");
            await RejectImportAsync(a, command with { OperationId = Guid.NewGuid() }, ct,
                HttpStatusCode.Conflict, "stale_preview");
            var log = await LogAsync(a, ct);
            Assert.Equal(active.Id, log.Active!.Id);
            var history = Assert.Single(log.History);
            Assert.Equal("fitnotes", history.ImportSource);
            Assert.Null(history.Plan);
            Assert.Equal(1, history.Revision);
            Assert.Equal(new DateTimeOffset(2025, 1, 1, 4, 0, 0, TimeSpan.Zero), history.StartedAt);
            Assert.Equal(history.StartedAt, history.FinishedAt);
            var entry = Assert.Single(history.Data.Entries);
            Assert.Equal(press.Id, entry.ExerciseId);
            Assert.Equal(new decimal?[] { 45.359m, 45m }, entry.Sets.Select(s => s.Weight));
            Assert.Equal("private-note", entry.Sets[0].Notes);
            Assert.Equal(2, (await ReportAsync(a, ct)).Current.WorkSets);
            var revision = Next(history, "revise", history.Data with { Title = "Revised" });
            Assert.Equal("fitnotes", (await ApplyWorkoutAsync(a, revision, ct)).ImportSource);
            Assert.Equal(JsonSerializer.Serialize(committed), JsonSerializer.Serialize(await ReadImportAsync(a, command, ct)));
            Assert.Equal("Revised", Assert.Single((await LogAsync(a, ct)).History).Data.Title);
            var remapped = input with
            {
                Csv = FitRows,
                Unit = "lb",
                TimeZone = "UTC",
                Mappings = [new("Press", other.Id)]
            };
            var duplicate = await ReadImportAsync(a, remapped, ct);
            Assert.Equal("duplicate", Assert.Single(duplicate.Workouts).Status);
            var nothing = new ImportCommit(Guid.NewGuid(), duplicate.PreviewId, remapped);
            await RejectImportAsync(a, nothing, ct, HttpStatusCode.BadRequest, "invalid_request");
            Assert.Empty((await LogAsync(b, ct)).History);
            Assert.Equal("ready", Assert.Single((await ReadImportAsync(b, remapped, ct)).Workouts).Status);
            var csv = Encoding.UTF8.GetString(TrainingArchiveReader.Format([history], 32_000).Csv);
            var archive = input with { Csv = csv, Mappings = [new(press.En.Name, press.Id)] };
            await RejectImportAsync(a, archive with { Csv = csv.Replace("ENIX-FIT-1", "ENIX-FIT-2") },
                ct, HttpStatusCode.BadRequest, "unknown_format");
            Assert.Equal("duplicate", Assert.Single((await ReadImportAsync(a, archive, ct)).Workouts).Status);
            var received = await ReadImportAsync(b, archive, ct);
            Assert.Equal("ready", Assert.Single(received.Workouts).Status);
            var restore = new ImportCommit(Guid.NewGuid(), received.PreviewId, archive);
            Assert.Equal("imported", Assert.Single((await ReadImportAsync(b, restore, ct)).Workouts).Status);
            var restored = Assert.Single((await LogAsync(b, ct)).History);
            Assert.Equal("fitnotes", restored.ImportSource);
            Assert.NotEqual(history.Id, restored.Id);
            var direct = Assert.Single((await ReadImportAsync(b, remapped, ct)).Workouts);
            Assert.NotEqual(restored.StartedAt, direct.StartedAt);
            Assert.Equal("duplicate", direct.Status);
        });

    private sealed class InterruptImport : SaveChangesInterceptor
    {
        public bool Stopped { get; private set; }

        public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result,
            CancellationToken cancellationToken = default)
        {
            if (!Stopped && eventData.Context!.ChangeTracker.Entries<ImportReceipt>().Any())
            {
                Stopped = true;
                throw new InvalidOperationException("Synthetic failure before the import transaction commits.");
            }
            return base.SavedChangesAsync(eventData, result, cancellationToken);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ImportFailureRollsBackSourcesAndConcurrentDistinctRetriesHaveOneWinner()
    {
        var gate = new InterruptImport();
        return WithOwnersAsync(async (a, _, ct) =>
        {
            var exercise = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "total");
            var input = new ImportRequest(FitRows, "UTC", "kg", [new("Press", exercise.Id)]);
            var preview = await ReadImportAsync(a, input, ct);
            var command = new ImportCommit(Guid.NewGuid(), preview.PreviewId, input);
            using var failed = await SendImportAsync(a, command, ct);
            Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
            Assert.True(gate.Stopped);
            Assert.Empty((await LogAsync(a, ct)).History);
            Assert.Equal(preview.PreviewId, (await ReadImportAsync(a, input, ct)).PreviewId);
            var responses = await Task.WhenAll(SendImportAsync(a, command, ct),
                SendImportAsync(a, command with { OperationId = Guid.NewGuid() }, ct));
            using var ok = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
            using var stale = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
            Assert.Contains("stale_preview", await stale.Content.ReadAsStringAsync(ct));
            Assert.Single((await LogAsync(a, ct)).History);
        }, services => services.ConfigureDbContext<TrainingStore>(options => options.AddInterceptors(gate)));
    }
}
