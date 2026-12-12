using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;

namespace EnixFit.Load;

internal sealed class CheckFailed(string reason) : Exception(reason);

internal static class Guard
{
    internal static void That(bool value, string reason)
    {
        if (!value) throw new CheckFailed(reason);
    }
}

internal sealed class Run
{
    private static readonly string[] Names = ["profile", "library", "programs", "training",
        "start", "save", "finish", "analytics"];
    private readonly List<double>[] samples = Names.Select(_ => new List<double>(40)).ToArray();
    private readonly DateTimeOffset started = DateTimeOffset.UtcNow;
    private readonly Stopwatch wall = Stopwatch.StartNew();
    private string phase = "prepare";
    private string? postgres;
    private int fixtureBytes;
    private double setupSeconds, warmupSeconds, measuredSeconds, cpuSeconds;
    private long peakBytes;
    private int active, maxActive;
    private bool controls;

    private static double Quantile(IEnumerable<double> observations, int p)
    {
        var sorted = observations.Order().ToArray();
        return sorted.Length == 0 ? 0 : sorted[(int)Math.Ceiling(p / 100.0 * sorted.Length) - 1];
    }

    private static object? QuantileOrNull(List<double> values, int p) =>
        values.Count == 0 ? null : Math.Round(Quantile(values, p), 3);

    private static int Budget(int step) => step < 4 ? 750 : step < 7 ? 1000 : 1500;

    private async Task WaveAsync(Journal[] clients, int step, bool measure, CancellationToken token)
    {
        var start = Stopwatch.GetTimestamp();
        async Task Invoke(Journal journal)
        {
            if (measure)
            {
                var current = Interlocked.Increment(ref active);
                lock (samples) maxActive = Math.Max(maxActive, current);
            }
            try
            {
                var elapsed = await journal.StepAsync(step, token);
                if (measure) lock (samples) samples[step].Add(elapsed);
            }
            finally
            {
                if (measure) Interlocked.Decrement(ref active);
            }
        }
        await Task.WhenAll(clients.Select(Invoke));
        // No catch-up bursts. Scheduling delay and response checks count towards throughput.
        var remaining = TimeSpan.FromMilliseconds(500) - Stopwatch.GetElapsedTime(start);
        if (remaining > TimeSpan.Zero && (!measure || samples[7].Count != 40))
            await Task.Delay(remaining, token);
    }

    private async Task ExecuteAsync(CancellationToken token)
    {
        await using var cluster = new LocalCluster();
        Console.Error.WriteLine("Local load test: preparing an isolated PostgreSQL cluster.");
        postgres = await cluster.StartAsync(token);
        phase = "host";
        Console.Error.WriteLine("Local load test: starting the loopback API.");
        await using var server = new LoopbackServer();
        var pin = await server.StartAsync(cluster, token);
        var day = DateOnly.FromDateTime(started.UtcDateTime);
        var clients = Enumerable.Range(1, 4).Select(n => new Journal(n, pin, day)).ToArray();
        try
        {
            phase = "fixture";
            Console.Error.WriteLine("Local load test: creating the synthetic histories.");
            await clients[0].HealthAsync(token);
            phase = "seed";
            foreach (var journal in clients) await journal.PrepareAsync(token);
            fixtureBytes = clients.Sum(c => c.CsvBytes);
            setupSeconds = wall.Elapsed.TotalSeconds;
            phase = "warmup";
            Console.Error.WriteLine("Local load test: warming up.");
            for (var step = 0; step < Names.Length; step++)
                await WaveAsync(clients, step, false, token);
            warmupSeconds = wall.Elapsed.TotalSeconds - setupSeconds;

            var api = server.Instance;
            api.Refresh();
            var before = api.TotalProcessorTime;
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(90));
            var measured = Stopwatch.StartNew();
            Console.Error.WriteLine("Local load test: measuring 320 requests.");
            try
            {
                for (var round = 0; round < 10; round++)
                    for (var step = 0; step < Names.Length; step++)
                    {
                        phase = "measure-" + Names[step];
                        await WaveAsync(clients, step, true, timeout.Token);
                    }
            }
            finally
            {
                measuredSeconds = measured.Elapsed.TotalSeconds;
                api.Refresh();
                cpuSeconds = (api.TotalProcessorTime - before).TotalSeconds;
                peakBytes = api.PeakWorkingSet64;
            }

            phase = "controls";
            Console.Error.WriteLine("Local load test: verifying replay and account isolation.");
            for (var i = 0; i < clients.Length; i++)
                await clients[i].VerifyAsync(clients[(i + 1) % clients.Length].LastSession, token);
            await clients[0].HealthAsync(token);
            controls = true;
            phase = "cleanup";
        }
        finally
        {
            foreach (var journal in clients) journal.Dispose();
        }
    }

    private int Report(string? error)
    {
        var total = samples.Sum(x => x.Count);
        var p99 = Quantile(samples.SelectMany(x => x), 99);
        var throughput = measuredSeconds == 0 ? 0 : total / measuredSeconds;
        var rows = samples.Select((values, step) => new
        {
            action = Names[step],
            count = values.Count,
            p50Ms = QuantileOrNull(values, 50),
            p95Ms = QuantileOrNull(values, 95),
            maxMs = QuantileOrNull(values, 100),
            p95BudgetMs = Budget(step),
            passed = values.Count == 40 && Quantile(values, 95) <= Budget(step)
        }).ToArray();
        var success = error == null && controls && rows.All(x => x.passed) && total == 320 &&
            maxActive == 4 && p99 <= 2000 && throughput >= 4 && measuredSeconds <= 90;
        var blocked = error != null && phase is "prepare" or "host" or "fixture" or "seed" or "warmup";
        var report = new
        {
            profile = "journal-1",
            result = success ? "passed" : blocked ? "blocked" : "failed",
            error, phase, started,
            apiSha256 = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(typeof(global::Program).Assembly.Location))),
            os = RuntimeInformation.OSDescription,
            architecture = RuntimeInformation.ProcessArchitecture.ToString(),
            runtime = RuntimeInformation.FrameworkDescription,
            processorsAvailableToRuntime = Environment.ProcessorCount,
            availableMemoryBytes = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes,
            postgres,
            fixture = new { version = "ENIX-FIT-1", utcDate = DateOnly.FromDateTime(started.UtcDateTime),
                plannedOwners = 4, plannedSessionsPerOwner = 120, setsPerSession = 2, csvBytes = fixtureBytes },
            verifiedReplayIsolationAndFinalState = controls,
            maxConcurrentOperations = maxActive,
            requestsValidated = total,
            p99Ms = total == 0 ? (double?)null : Math.Round(p99, 3),
            throughputPerSecond = Math.Round(throughput, 3),
            p99BudgetMs = 2000, minimumThroughputPerSecond = 4,
            setupSeconds, warmupSeconds, measuredSeconds, totalSeconds = wall.Elapsed.TotalSeconds,
            apiCpuSeconds = cpuSeconds,
            apiPeakWorkingSetBytes = peakBytes,
            rows
        };
        var json = JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true });
        Console.WriteLine(json);
        if (Directory.Exists(LocalCluster.Root) && File.GetAttributes(LocalCluster.Root).HasFlag(FileAttributes.ReparsePoint) == false &&
            !File.GetAttributes(".local").HasFlag(FileAttributes.ReparsePoint))
        {
            var name = $"report-{started:yyyyMMdd-HHmmss-fffffff}.json";
            using var output = new FileStream(Path.Combine(LocalCluster.Root, name), FileMode.CreateNew);
            output.Write(System.Text.Encoding.UTF8.GetBytes(json));
        }
        return success ? 0 : blocked ? 2 : 1;
    }

    internal static async Task<int> Main(string[] args)
    {
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        // The PowerShell launcher supplies a private, minimal environment. Do not
        // accept a regular workstation session with credentials or target overrides.
        string[] blocked = ["PG", "ENIX_", "CONNECTIONSTRINGS", "ASPNETCORE_", "AWS_", "BODYPHOTOS",
            "Kestrel", "OTEL_", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "DOTNET_ENVIRONMENT"];
        if (Environment.GetEnvironmentVariables().Keys.Cast<string>().Any(name =>
            blocked.Any(prefix => name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)))) return 2;
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(180));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; limit.Cancel(); };
        if (args is ["--owned-child"])
        {
            try { return await LoopbackServer.ServeAsync(limit.Token); }
            catch (Exception problem)
            {
                // Never pass through provider messages, connection information or query text.
                Console.WriteLine($"BLOCKED {LoopbackServer.Phase}-{problem.GetBaseException().GetType().Name}");
                return 2;
            }
        }
        if (args.Length != 0) return 2;
        var run = new Run();
        string? failure = null;
        try { await run.ExecuteAsync(limit.Token); }
        catch (CheckFailed problem) { failure = problem.Message; }
        catch (HttpRequestException problem)
        {
            var cause = problem.GetBaseException();
            failure = $"{problem.HttpRequestError}-{cause.GetType().Name}-{cause.HResult:X8}";
        }
        catch (OperationCanceledException) { failure = "timeout-or-cancellation"; }
        catch (Exception problem) { failure = problem.GetType().Name; }
        try { return run.Report(failure); }
        catch { Console.Error.WriteLine("Local report unavailable"); return 2; }
    }
}
