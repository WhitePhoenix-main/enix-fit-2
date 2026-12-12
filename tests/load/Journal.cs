using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EnixFit.Analytics;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Training;

namespace EnixFit.Load;

internal sealed class Journal : IDisposable
{
    private readonly HttpClient client;
    private readonly DateOnly day;
    private readonly string label;
    private readonly int weight;
    private readonly HashSet<Guid> completed = [];
    private string? csrf;
    private Guid owner, movement;
    private WorkoutCommand? last;
    internal Guid LastSession => last!.SessionId;
    internal int CsvBytes { get; private set; }

    internal Journal(int position, byte[] pinnedCertificate, DateOnly day)
    {
        this.day = day;
        label = "load-" + position + "-";
        weight = 30 + position;
        var handler = new HttpClientHandler
        {
            AllowAutoRedirect = false,
            UseProxy = false,
            MaxConnectionsPerServer = 1,
            CookieContainer = new CookieContainer(),
            ServerCertificateCustomValidationCallback = (request, cert, _, errors) =>
                request.RequestUri?.GetLeftPart(UriPartial.Authority) == LocalCluster.Origin &&
                cert != null &&
                (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) == 0 &&
                CryptographicOperations.FixedTimeEquals(pinnedCertificate, cert.GetCertHash(HashAlgorithmName.SHA256))
        };
        client = new HttpClient(handler)
        {
            BaseAddress = new Uri(LocalCluster.Origin + "/api/v1/"), Timeout = TimeSpan.FromSeconds(5),
            MaxResponseContentBufferSize = 2 * 1024 * 1024
        };
        client.DefaultRequestHeaders.Add("Origin", LocalCluster.Origin);
    }

    private async Task<(T Value, double Milliseconds)> Send<T>(string path, CancellationToken token,
        object? body = null, HttpStatusCode expected = HttpStatusCode.OK) where T : class
    {
        using var request = new HttpRequestMessage(body == null ? HttpMethod.Get : HttpMethod.Post,
            new Uri(client.BaseAddress!, path));
        Guard.That(request.RequestUri!.GetLeftPart(UriPartial.Authority) == LocalCluster.Origin, "unexpected-url");
        if (owner != Guid.Empty) request.Headers.Add("X-Expected-Actor", owner.ToString("D"));
        if (body != null)
        {
            request.Headers.Add("X-CSRF-TOKEN", csrf!);
            request.Content = new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(body, body.GetType(),
                JsonSerializerOptions.Web));
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        }
        var started = Stopwatch.GetTimestamp();
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseContentRead, token);
        var bytes = await response.Content.ReadAsByteArrayAsync(token);
        var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        Guard.That(response.StatusCode == expected, "http-" + (int)response.StatusCode);
        Guard.That(response.Headers.CacheControl?.NoStore == true, "missing-no-store");
        if (body is WorkoutCommand operation)
        {
            Guard.That(response.Headers.GetValues("X-Operation-Id").Single() == operation.OperationId.ToString("D") &&
                response.Headers.GetValues("X-Applied-Revision").Single() == (operation.BaseRevision + 1).ToString(),
                "invalid-receipt");
        }
        if (expected == HttpStatusCode.NotFound)
        {
            using var error = JsonDocument.Parse(bytes);
            Guard.That(!error.RootElement.TryGetProperty("data", out _) &&
                !error.RootElement.TryGetProperty("snapshots", out _), "foreign-data");
            return (null!, elapsed);
        }
        return (JsonSerializer.Deserialize<T>(bytes, JsonSerializerOptions.Web) ?? throw new CheckFailed("bad-json"),
            elapsed);
    }

    internal async Task HealthAsync(CancellationToken token)
    {
        foreach (var route in new[] { "live", "ready" })
        {
            var response = await Send<Dictionary<string, string>>("/api/health/" + route, token);
            Guard.That(response.Value["status"] == "healthy", "not-ready");
        }
    }

    private string Fixture()
    {
        var csv = new StringBuilder("format,session_id,start_utc,end_utc,workout_title,unit,entry_index," +
            "exercise_title,load,set_index,kind,weight,reps,duration_seconds,distance_meters,set_notes,source,source_day\r\n");
        for (var i = 120; i >= 1; i--)
        {
            var date = day.AddDays(-i).ToString("yyyy-MM-dd");
            var id = Guid.NewGuid();
            for (var set = 1; set <= 2; set++)
                csv.Append($"ENIX-FIT-1,{id:D},{date}T08:00:00.000Z,{date}T08:30:00.000Z,\"txt:{label}seed-{i}\"," +
                    $"kg,1,\"txt:Bench\",total,{set},work,{weight},8,,,\"txt:\",enix,\r\n");
        }
        return csv.ToString();
    }

    internal async Task PrepareAsync(CancellationToken token)
    {
        csrf = (await Send<CsrfToken>("auth/csrf", token)).Value.Token;
        var profile = (await Send<Profile>("auth/register", token, new Credentials
        {
            Email = $"{Guid.NewGuid():N}@example.invalid",
            Password = Convert.ToHexString(RandomNumberGenerator.GetBytes(24))
        })).Value;
        owner = profile.Id;
        Guard.That(owner != Guid.Empty && profile.Entitlements?.Tier == "free", "unexpected-account");
        var auth = (await Send<CsrfToken>("auth/csrf", token)).Value;
        Guard.That(auth.Id == owner, "csrf-actor");
        csrf = auth.Token;
        var catalog = (await Send<Library>("library", token)).Value;
        Guard.That(catalog.UserId == owner, "library-owner");
        movement = catalog.Exercises.Single(e => e.Media == "bench" && e.Load == "total").Id;
        var input = new ImportRequest(Fixture(), "UTC", "kg", [new ImportMapping("Bench", movement)]);
        CsvBytes = Encoding.UTF8.GetByteCount(input.Csv);
        var preview = (await Send<ImportReport>("training/import/preview", token, input)).Value;
        ValidateImport(preview, "ready");
        var committed = (await Send<ImportReport>("training/import/commit", token,
            new ImportCommit(Guid.NewGuid(), preview.PreviewId, input))).Value;
        ValidateImport(committed, "imported");
        await ReportAsync(false, token);
    }

    private void ValidateImport(ImportReport report, string status) =>
        Guard.That(report.UserId == owner && report.Format == "enix" && report.Issues.Length == 0 &&
            report.Workouts.Length == 120 && report.Workouts.All(w => w.Status == status && w.Sets.Length == 2),
            "fixture-" + status);

    private async Task<double> ReportAsync(bool final, CancellationToken token)
    {
        var from = day.AddDays(-120);
        var to = final ? DateOnly.FromDateTime(DateTime.UtcNow) : day.AddDays(-1);
        var result = await Send<AnalyticsReport>($"analytics?from={from:yyyy-MM-dd}&to={to:yyyy-MM-dd}", token);
        var expected = final ? 131 : 120;
        Guard.That(result.Value.UserId == owner && result.Value.Previous == null &&
            result.Value.Current.Sessions == expected && result.Value.Current.WorkSets == 2 * expected &&
            result.Value.Current.Workouts.All(w => w.Title.StartsWith(label, StringComparison.Ordinal)) &&
            (!final || completed.IsSubsetOf(result.Value.Current.Workouts.Select(w => w.SessionId))), "analytics");
        return result.Milliseconds;
    }

    private async Task<double> HistoryAsync(CancellationToken token)
    {
        var response = await Send<TrainingLog>("training", token);
        var log = response.Value;
        Guard.That(log.UserId == owner && log.Active == null && log.History.Length == 50 &&
            log.History.All(w => w.Data.Title.StartsWith(label, StringComparison.Ordinal) && w.Status == "completed") &&
            log.History.Select(w => w.Id).Distinct().Count() == 50 && completed.IsSubsetOf(log.History.Select(w => w.Id)),
            "history");
        return response.Milliseconds;
    }

    private async Task<double> WriteAsync(int step, CancellationToken token)
    {
        WorkoutSet Set() => new(Guid.NewGuid(), true, weight, 8, null, null, null, null,
            "work", "normal", "both", false, "regular", "", []);
        var data = step switch
        {
            4 => new WorkoutData(label + completed.Count, "", [], null, 0),
            5 => last!.Data with { Entries = [new WorkoutEntry(Guid.NewGuid(), movement, 0, "", [Set(), Set()])] },
            _ => last!.Data
        };
        var command = new WorkoutCommand(step == 4 ? Guid.NewGuid() : LastSession, Guid.NewGuid(), step - 4,
            step switch { 4 => "start", 5 => "save", _ => "finish" }, "UTC", "kg", null, data);
        var (session, elapsed) = await Send<WorkoutSession>("training/operations", token, command);
        Guard.That(session.Id == command.SessionId && session.Revision == command.BaseRevision + 1 &&
            session.Status == (step == 6 ? "completed" : "active") && session.Data.Title == data.Title &&
            (step == 4 || session.Data.Entries.Single().ExerciseId == movement &&
                session.Data.Entries.Single().Sets.Length == 2 &&
                session.Data.Entries.Single().Sets.All(s => s.Done && s.Weight == weight && s.Reps == 8)), "write");
        last = command;
        if (step == 6) Guard.That(completed.Add(session.Id), "duplicate");
        return elapsed;
    }

    internal async Task<double> StepAsync(int step, CancellationToken token)
    {
        switch (step)
        {
            case 0:
                var profile = await Send<Profile>("profile", token);
                Guard.That(profile.Value.Id == owner && profile.Value.Entitlements?.Tier == "free", "profile");
                return profile.Milliseconds;
            case 1:
                var library = await Send<Library>("library", token);
                Guard.That(library.Value.UserId == owner && library.Value.Exercises.Any(x => x.Id == movement), "catalog");
                return library.Milliseconds;
            case 2:
                var plans = await Send<ProgramBook>("programs", token);
                Guard.That(plans.Value.UserId == owner && plans.Value.Programs.Length == 0, "plans");
                return plans.Milliseconds;
            case 3: return await HistoryAsync(token);
            case 4 or 5 or 6: return await WriteAsync(step, token);
            case 7: return await ReportAsync(false, token);
            default: throw new CheckFailed("invalid-step");
        }
    }

    internal async Task VerifyAsync(Guid unrelated, CancellationToken token)
    {
        Guard.That(completed.Count == 11 && !completed.Contains(unrelated), "control-sessions");
        var replay = (await Send<WorkoutSession>("training/operations", token, last!)).Value;
        Guard.That(replay.Id == LastSession && replay.Revision == 3 && replay.Status == "completed", "replay");
        await HistoryAsync(token);
        await ReportAsync(true, token);
        await Send<WorkoutSession>("training/" + unrelated.ToString("D"), token, expected: HttpStatusCode.NotFound);
    }

    public void Dispose() => client.Dispose();
}
