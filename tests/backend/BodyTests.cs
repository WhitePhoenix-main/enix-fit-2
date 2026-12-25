using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Body;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string BodyPath = "/api/v1/body";

    private static BodyCommand RecordValue(int revision, string metric = "weight", decimal value = 75.123m,
        string unit = "kg", int day = 1) =>
        new(Guid.NewGuid(), revision, "addEntry", null, null, metric, new(2026, 1, day), value, unit);

    private static BodyCommand AddMeasurementType(int revision, string name = "Талия") =>
        new(Guid.NewGuid(), revision, "addMetric", null, name, null, null, null, null);

    [Fact]
    public async Task R05_MeasurementsAndGoalsKeepThousandthsAndDistinguishZeroFatFromMissingValues()
    {
        var metric = Guid.NewGuid().ToString("D");
        foreach (var sample in new[] { RecordValue(0, "weight", 75.123m), RecordValue(0, "weight", 0.001m, "lb"),
            RecordValue(0, "fat", 0, "percent"), RecordValue(0, "fat", 20.999m, "percent"),
            RecordValue(0, metric, 38.104m, "cm"), RecordValue(0, metric, 15.003m, "in") })
        {
            foreach (var command in new[] { sample, sample with { Id = Guid.NewGuid(), Action = "editEntry" },
                sample with { Action = "setGoal", Date = null } })
            {
                var json = JsonSerializer.Serialize(command, JsonSerializerOptions.Web);
                var restored = await ReadBodyCommandAsync(json);
                Assert.True(BodyRules.ValidCommand(restored));
                Assert.Equal(command, restored);
                Assert.False(BodyRules.ValidCommand(restored with { Value = null }));
                Assert.False(BodyRules.ValidCommand(restored with { Value = command.Value + 0.0001m }));
            }
        }
    }

    private static async Task<BodyCommand> ReadBodyCommandAsync(string json)
    {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(json));
        return (await BodyEndpoints.ReadCommandAsync(stream, TestContext.Current.CancellationToken))!;
    }

    [Fact]
    public async Task R05_NumberOutsideMeasurementPrecisionCannotSilentlyRoundToAnAllowedValue()
    {
        var json = JsonSerializer.Serialize(RecordValue(0, "fat", 75.123m, "percent"), JsonSerializerOptions.Web);
        foreach (var raw in new[] { "75.123000000000000000000000000001", "1e-40", "-1e-40",
            "1e-2147483648", "0.1e-2147483647", "1e+2147483647", "1e-" + new string('9', 6000),
            "1e+" + new string('9', 6000), "\"75.123\"" })
            await Assert.ThrowsAsync<JsonException>(() => ReadBodyCommandAsync(json.Replace("75.123", raw)));
        foreach (var (raw, expected) in new (string, decimal)[] { ("1e-3", 0.001m), ("0", 0m), ("0.00", 0m),
            ("8.01E+1", 80.1m), ("80.100", 80.1m), ("75.123000000000000000000000000000", 75.123m) })
        {
            var command = await ReadBodyCommandAsync(json.Replace("75.123", raw));
            Assert.True(BodyRules.ValidCommand(command));
            Assert.Equal(expected, command.Value);
        }
    }

    private static async Task<HttpResponseMessage> BodyRequestAsync(LibraryOwner actor, object? body,
        CancellationToken ct, Guid? expected = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(body == null ? HttpMethod.Get : HttpMethod.Post,
            body == null ? BodyPath : BodyPath + "/operations");
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (body != null)
        {
            if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
            request.Content = body is string raw ? new StringContent(raw, Encoding.UTF8, "application/json")
                : JsonContent.Create(body);
        }
        var response = await actor.Client.SendAsync(request, ct);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return response;
    }

    private static async Task<BodyBook> MeasurementsAsync(LibraryOwner actor, CancellationToken ct,
        BodyCommand? command = null, int? applied = null)
    {
        using var response = await BodyRequestAsync(actor, command, ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var book = (await response.Content.ReadFromJsonAsync<BodyBook>(ct))!;
        Assert.Equal(actor.Id, book.UserId);
        if (command != null)
        {
            Assert.Equal(command.OperationId.ToString(), Assert.Single(response.Headers.GetValues("X-Operation-Id")));
            Assert.Equal((applied ?? book.Revision).ToString(),
                Assert.Single(response.Headers.GetValues("X-Applied-Revision")));
        }
        return book;
    }

    private static async Task RejectMeasurementAsync(LibraryOwner actor, object payload, CancellationToken ct,
        HttpStatusCode expected = HttpStatusCode.BadRequest, string code = "invalid_request")
    {
        using var response = await BodyRequestAsync(actor, payload, ct);
        Assert.Equal(expected, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        Assert.Equal(code, json.RootElement.GetProperty("code").GetString());
        Assert.False(response.Headers.Contains("X-Operation-Id"));
    }

    [Fact]
    public async Task BodyContractRequiresSessionActorAndStrictNullableValues()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var read = await client.GetAsync(BodyPath, ct);
        Assert.Equal(HttpStatusCode.Unauthorized, read.StatusCode);
        Assert.True(read.Headers.CacheControl?.NoStore);
        using var write = await client.PostAsJsonAsync(BodyPath + "/operations", RecordValue(0), ct);
        Assert.Equal(HttpStatusCode.Unauthorized, write.StatusCode);
        using var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", ct));
        var paths = doc.RootElement.GetProperty("paths");
        foreach (var (path, method) in new[] { (BodyPath, "get"), (BodyPath + "/operations", "post") })
        {
            var endpoint = paths.GetProperty(path).GetProperty(method);
            Assert.True(endpoint.GetProperty("security")[0].TryGetProperty("Session", out _));
            var headers = endpoint.GetProperty("parameters").EnumerateArray().Where(param =>
                    param.GetProperty("required").GetBoolean())
                .Select(param => param.GetProperty("name").GetString()).ToArray();
            Assert.Contains("X-Expected-Actor", headers);
            Assert.Equal(method == "post", headers.Contains("X-CSRF-TOKEN"));
        }
        var models = doc.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var name in new[] { "BodyCommand", "BodyBook", "BodyMetric", "BodyEntry", "BodyGoal", "BodyPhoto" })
        {
            var model = models.GetProperty(name);
            Assert.Equal(model.GetProperty("properties").EnumerateObject().Count(),
                model.GetProperty("required").GetArrayLength());
        }
        var command = models.GetProperty("BodyCommand").GetProperty("properties");
        Assert.Equal(6, command.GetProperty("action").GetProperty("enum").GetArrayLength());
        Assert.Contains(command.GetProperty("unit").GetProperty("enum").EnumerateArray(),
            value => value.ValueKind == JsonValueKind.Null);
        Assert.Equal(new[] { "null", "number" }, command.GetProperty("value").GetProperty("type").EnumerateArray()
            .Select(type => type.GetString()).Order().ToArray());
        Assert.DoesNotContain("objectKey", models.GetProperty("BodyPhoto").GetRawText());
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task BodyCommandsArePrivateAndNeverAllowAnotherOwnersMetricOrEntry() =>
        WithOwnersAsync(async (a, b, ct) =>
        {
            var empty = await MeasurementsAsync(a, ct);
            Assert.Equal(0, empty.Revision);
            Assert.Empty(empty.Metrics);
            Assert.Empty(empty.Goals);
            Assert.Empty(empty.Photos);
            Assert.Empty(empty.Entries);
            var create = AddMeasurementType(0, "  Талия  ");
            using var csrf = await BodyRequestAsync(a, create, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            using var wrong = await BodyRequestAsync(a, create, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
            using var wrongRead = await BodyRequestAsync(a, null, ct, b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, wrongRead.StatusCode);
            using var missing = await a.Client.GetAsync(BodyPath, ct);
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

            var first = Assert.Single((await MeasurementsAsync(a, ct, create)).Metrics);
            Assert.Equal("Талия", first.Name);
            Assert.Equal(Guid.Parse(first.Key).ToString("D"), first.Key);
            await RejectMeasurementAsync(a, AddMeasurementType(1, "таЛИЯ"), ct,
                HttpStatusCode.Conflict, "duplicate_metric");
            var second = Assert.Single((await MeasurementsAsync(b, ct, create)).Metrics);
            Assert.NotEqual(first.Key, second.Key);
            foreach (var (owner, key) in new[] { (a, second.Key), (b, first.Key) })
            {
                var invalid = RecordValue(1, key, 100m, "cm");
                await RejectMeasurementAsync(owner, invalid, ct, HttpStatusCode.NotFound, "not_found");
                await RejectMeasurementAsync(owner, invalid with { Action = "setGoal", Date = null }, ct,
                    HttpStatusCode.NotFound, "not_found");
            }
            var entry = Assert.Single((await MeasurementsAsync(a, ct, RecordValue(1, first.Key, 38.125m, "in")))
                .Entries);
            var forged = RecordValue(1, second.Key, 12m, "cm") with { Id = entry.Id, Action = "editEntry" };
            await RejectMeasurementAsync(b, forged, ct, HttpStatusCode.NotFound, "not_found");
            var remove = new BodyCommand(Guid.NewGuid(), 1, "removeEntry", entry.Id, null, null, null, null, null);
            await RejectMeasurementAsync(b, remove, ct, HttpStatusCode.NotFound, "not_found");
            await RejectMeasurementAsync(b, remove with { Id = Guid.NewGuid() }, ct,
                HttpStatusCode.NotFound, "not_found");
            Assert.Empty((await MeasurementsAsync(b, ct)).Entries);
            Assert.Equal(entry, Assert.Single((await MeasurementsAsync(a, ct)).Entries));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task BodyEntryCorrectionKeepsExactUnitsOtherDatesAndGoalsWhenPhotoStorageIsDisabled() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var first = RecordValue(0, value: 9999.999m) with { Date = new(1970, 1, 1) };
            var initial = await MeasurementsAsync(a, ct, first);
            Assert.False(initial.PhotosEnabled);
            var id = Assert.Single(initial.Entries).Id;
            var second = RecordValue(1, value: 0.001m, unit: "lb") with { Date = new(9998, 12, 31) };
            var next = await MeasurementsAsync(a, ct, second);
            Assert.Equal(0.001m, next.Entries[0].Value);
            Assert.Equal("lb", next.Entries[0].Unit);
            Assert.Equal(9999.999m, next.Entries[1].Value);
            await RejectMeasurementAsync(a, RecordValue(2) with { Date = first.Date }, ct,
                HttpStatusCode.Conflict, "duplicate_day");
            await RejectMeasurementAsync(a, RecordValue(2) with { Action = "editEntry", Id = id, Date = second.Date },
                ct, HttpStatusCode.Conflict, "duplicate_day");
            await RejectMeasurementAsync(a, RecordValue(2, "fat", 30, "percent") with
            {
                Id = id,
                Action = "editEntry"
            }, ct);
            var corrected = RecordValue(2, value: 100.002m, unit: "lb") with { Id = id, Action = "editEntry" };
            var saved = await MeasurementsAsync(a, ct, corrected);
            Assert.Contains(new BodyEntry(id, "weight", corrected.Date!.Value, 100.002m, "lb"), saved.Entries);
            var fat = RecordValue(3, "fat", 0m, "percent");
            await MeasurementsAsync(a, ct, fat);
            await MeasurementsAsync(a, ct, RecordValue(4, "fat", 100, "percent", 2));
            var goal = RecordValue(5, value: 45.125m) with { Action = "setGoal", Date = null };
            await MeasurementsAsync(a, ct, goal);
            var replaced = await MeasurementsAsync(a, ct, goal with
            {
                OperationId = Guid.NewGuid(),
                BaseRevision = 6,
                Value = 98.999m,
                Unit = "lb"
            });
            Assert.Equal(new BodyGoal("weight", 98.999m, "lb"), Assert.Single(replaced.Goals));
            var removed = await MeasurementsAsync(a, ct,
                new BodyCommand(Guid.NewGuid(), 7, "removeEntry", id, null, null, null, null, null));
            Assert.Single(removed.Goals);
            Assert.Equal(3, removed.Entries.Length);
            Assert.DoesNotContain(removed.Entries, item => item.Id == id);
            var replay = await MeasurementsAsync(a, ct, corrected, 3);
            Assert.Equal(8, replay.Revision);
            Assert.DoesNotContain(replay.Entries, item => item.Id == id);
            var clear = new BodyCommand(Guid.NewGuid(), 8, "clearGoal", null, null, "weight", null, null, null);
            var cleared = await MeasurementsAsync(a, ct, clear);
            Assert.Empty(cleared.Goals);
            Assert.Equal(removed.Entries, cleared.Entries);
            await RejectMeasurementAsync(a, clear with { OperationId = Guid.NewGuid(), BaseRevision = 9 }, ct,
                HttpStatusCode.NotFound, "not_found");
        }, services => services.AddSingleton<IPhotoAvailability, DisabledPhotos>());

    private sealed class DisabledPhotos : IPhotoAvailability
    {
        public bool Enabled => false;
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task MeasurementsRejectMalformedOrOutOfRangeInputWithoutAdvancingRevision() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var input = RecordValue(0);
            var valid = JsonSerializer.Serialize(input, JsonSerializerOptions.Web);
            foreach (var invalid in new object[]
            {
                "null", "{", valid.Replace("\"id\":null,", ""), valid.Replace("\"name\":null,", ""),
                valid.Replace("\"value\":75.123", "\"value\":\"75.123\""),
                valid.Replace("75.123", "75.123000000000000000000000000001"),
                valid.Replace("75.123", "1e-" + new string('9', 6000)),
                valid.Replace("75.123", "1e+" + new string('9', 6000)),
                JsonSerializer.Serialize(RecordValue(0, "fat", 75.123m, "percent"), JsonSerializerOptions.Web)
                    .Replace("75.123", "1e-40"),
                "{\"userId\":null," + valid[1..], "{\"action\":\"addEntry\"," + valid[1..],
                input with { OperationId = Guid.Empty }, input with { Id = Guid.NewGuid() },
                input with { Name = "x" }, input with { Action = "editEntry" }, input with { Date = null },
                input with { Action = "removeEntry" }, input with { Action = "other" },
                input with { Date = new(1969, 12, 31) }, input with { Date = new(9999, 1, 1) },
                input with { Action = "setGoal" }, input with { Action = "clearGoal" },
                input with { Unit = "cm" }, input with { Unit = null }, input with { Metric = "unknown" },
                input with { Value = 0 }, input with { Value = 10000 }, input with { Value = 1.0001m },
                input with { Value = null }, input with { Metric = "fat" }, input with { BaseRevision = -1 },
                RecordValue(0, "fat", -0.001m, "percent"), RecordValue(0, "fat", 100.001m, "percent"),
                RecordValue(0, Guid.NewGuid().ToString("D"), 10, "kg"),
                RecordValue(0, "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA", 10, "cm"),
                AddMeasurementType(0, "  "), AddMeasurementType(0, "a\tb"), AddMeasurementType(0, new string('a', 49)),
                AddMeasurementType(0) with { Metric = "weight" }, AddMeasurementType(0) with { Unit = "cm" }
            })
                await RejectMeasurementAsync(a, invalid, ct);
            var empty = await MeasurementsAsync(a, ct);
            Assert.Equal(0, empty.Revision);
            Assert.Empty(empty.Entries);
            Assert.Empty(empty.Goals);
            Assert.Empty(empty.Metrics);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ConcurrentMeasurementRetriesShareOneReceiptAndConflictingWritersRequireRefresh() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var initial = RecordValue(0, value: 80.1m);
            var copies = await Task.WhenAll(MeasurementsAsync(a, ct, initial),
                MeasurementsAsync(a, ct, initial with { Value = 80.100m }));
            Assert.All(copies, book => Assert.Equal(1, book.Revision));
            Assert.Equal(copies[0].Entries, copies[1].Entries);
            await RejectMeasurementAsync(a, initial with { Value = 80.101m }, ct, HttpStatusCode.Conflict,
                "operation_reused");

            var writes = await Task.WhenAll(BodyRequestAsync(a, RecordValue(1, day: 2), ct),
                BodyRequestAsync(a, RecordValue(1, day: 3), ct));
            using var accepted = Assert.Single(writes, result => result.StatusCode == HttpStatusCode.OK);
            using var stale = Assert.Single(writes, result => result.StatusCode == HttpStatusCode.Conflict);
            using var problem = JsonDocument.Parse(await stale.Content.ReadAsStringAsync(ct));
            Assert.Equal("stale_revision", problem.RootElement.GetProperty("code").GetString());
            var latest = await MeasurementsAsync(a, ct, initial, applied: 1);
            Assert.Equal(2, latest.Revision);
            Assert.Equal(2, latest.Entries.Length);
            Assert.Equal((await MeasurementsAsync(a, ct)).Entries, latest.Entries);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task AllFiftyCustomMetricsPlusBuiltInEntriesAreReturnedWithoutTruncation() =>
        WithOwnersAsync(async (a, _, ct) =>
        {
            var book = await MeasurementsAsync(a, ct, AddMeasurementType(0, new string('a', 48)));
            for (var i = 1; i < 50; i++)
                book = await MeasurementsAsync(a, ct, AddMeasurementType(i, $"Measure {i}"));
            Assert.Equal(50, book.Metrics.Length);
            await RejectMeasurementAsync(a, AddMeasurementType(50), ct, HttpStatusCode.Conflict, "metric_limit");
            foreach (var key in book.Metrics.Select(metric => metric.Key))
                book = await MeasurementsAsync(a, ct, RecordValue(book.Revision, key, 0.001m, "cm"));
            book = await MeasurementsAsync(a, ct, RecordValue(book.Revision, "fat", 12.345m, "percent"));
            book = await MeasurementsAsync(a, ct, RecordValue(book.Revision));
            Assert.Equal(52, book.Entries.Length);
            Assert.Equal(102, book.Revision);
            Assert.Equal(book.Entries, (await MeasurementsAsync(a, ct)).Entries);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task MeasurementsAndPhotosShareTheRevisionAndReceiptNamespaceWithoutRestoringDeletedImages() =>
        WithPhotoOwnersAsync(new PhotoTestObjects(), async (a, _, services, ct) =>
        {
            var files = Assert.IsType<PhotoTestObjects>(services.GetRequiredService<IPhotoObjects>()).Files;
            var measurement = RecordValue(0);
            await MeasurementsAsync(a, ct, measurement);
            var upload = PhotoTests.Squares();
            using var stale = await PhotoRequestAsync(a, upload, ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            upload = upload with { BaseRevision = 1 };
            using var reused = await PhotoRequestAsync(a, upload with { OperationId = measurement.OperationId }, ct);
            Assert.Equal(HttpStatusCode.Conflict, reused.StatusCode);
            Assert.Empty(files);

            var book = await SavePhotoAsync(a, upload, ct);
            Assert.Equal(2, book.Revision);
            var image = Assert.Single(book.Photos);
            Assert.Single(files);
            Assert.Single(book.Entries);
            await RejectMeasurementAsync(a, RecordValue(1, day: 2), ct, HttpStatusCode.Conflict, "stale_revision");
            var updated = await MeasurementsAsync(a, ct, RecordValue(2, day: 2));
            Assert.Equal(image, Assert.Single(updated.Photos));
            var deleted = await SavePhotoAsync(a, new PhotoChange(Guid.NewGuid(), 3, "delete", image.Id, null), ct);
            Assert.Empty(deleted.Photos);
            var replay = await SavePhotoAsync(a, upload, ct);
            Assert.Equal(4, replay.Revision);
            Assert.Empty(replay.Photos);
            Assert.Empty(files);
            Assert.Equal(updated.Entries, replay.Entries);
        });
}
