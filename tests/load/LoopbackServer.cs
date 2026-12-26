using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace EnixFit.Load;

internal sealed partial class LocalCluster
{
    internal const int PgPort = 55439;
    internal const int ApiPort = 55187;
    internal const string Origin = "https://127.0.0.1:55187";
    static partial void CheckServerPort() => FreePort(ApiPort);
}

// A separate child process runs the existing Release API assembly over Kestrel.
// No browser or user data, shared Data Protection keyring, external exporter or test-tier override.
internal sealed class LoopbackServer : IAsyncDisposable
{
    private Process? child;
    private Task<string>? stderr;
    internal static string Phase { get; private set; } = "host-pipes";
    private bool ready;
    internal Process Instance => child ?? throw new CheckFailed("host-unavailable");

    internal async Task<byte[]> StartAsync(LocalCluster cluster, CancellationToken token)
    {
        var start = new ProcessStartInfo(Environment.ProcessPath ?? throw new CheckFailed("host-executable"))
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        if (Path.GetFileNameWithoutExtension(start.FileName).Equals("dotnet", StringComparison.OrdinalIgnoreCase))
            start.ArgumentList.Add(typeof(LoopbackServer).Assembly.Location);
        start.ArgumentList.Add("--owned-child");
        child = Process.Start(start) ?? throw new CheckFailed("host-start");
        stderr = child.StandardError.ReadToEndAsync();
        await child.StandardInput.WriteLineAsync(cluster.Run);
        await child.StandardInput.WriteLineAsync(cluster.Password);
        using var waiting = CancellationTokenSource.CreateLinkedTokenSource(token);
        waiting.CancelAfter(TimeSpan.FromSeconds(45));
        while (await child.StandardOutput.ReadLineAsync(waiting.Token) is { } line)
        {
            if (line.StartsWith("BLOCKED ", StringComparison.Ordinal) && line.Length < 100 &&
                line[8..].All(c => char.IsAsciiLetterOrDigit(c) || c == '-'))
                throw new CheckFailed(line[8..]);
            if (line.StartsWith("READY ", StringComparison.Ordinal) && line.Length == 70)
            {
                ready = true;
                _ = child.StandardOutput.ReadToEndAsync();
                return Convert.FromHexString(line[6..]);
            }
        }
        throw new CheckFailed("host-not-ready");
    }

    private static async Task MigrateAsync(string connection, CancellationToken token)
    {
        var settings = new ConfigurationManager();
        settings["ConnectionStrings:Postgres"] = connection;
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(settings);
        services.AddLogging();
        services.AddIdentityModule();
        services.AddBillingModule();
        services.AddExercisesModule();
        services.AddProgramsModule();
        services.AddTrainingModule();
        services.AddProgressionModule();
        services.AddBodyModule();
        services.AddSocialModule();
        services.AddCoachingModule();
        await using var provider = services.BuildServiceProvider();
        await provider.MigrateIdentityAsync(token);
        await provider.MigrateBillingAsync(token);
        await provider.MigrateExercisesAsync(token);
        await provider.MigrateProgramsAsync(token);
        await provider.MigrateTrainingAsync(token);
        await provider.MigrateProgressionAsync(token);
        await provider.MigrateBodyAsync(token);
        await provider.MigrateSocialAsync(token);
        await provider.MigrateCoachingAsync(token);
    }

    private sealed class Api(string connection) : WebApplicationFactory<global::Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(Environments.Development);
            builder.UseSetting("ConnectionStrings:Postgres", connection);
            builder.UseSetting("Security:BrowserOrigin", LocalCluster.Origin);
            builder.UseSetting("OTEL_EXPORTER_OTLP_ENDPOINT", "");
            builder.ConfigureServices(s => s.AddDataProtection().UseEphemeralDataProtectionProvider());
            builder.ConfigureLogging(log => log.ClearProviders());
        }
    }

    internal static async Task<int> ServeAsync(CancellationToken token)
    {
        Guard.That(Console.IsInputRedirected && Console.IsOutputRedirected, "requires-private-pipes");
        var run = await Console.In.ReadLineAsync(token) ?? "";
        var password = await Console.In.ReadLineAsync(token) ?? "";
        var connection = LocalCluster.Connection(run, password);
        var directory = Path.Combine(LocalCluster.Root, run);
        Phase = "host-probe";
        Guard.That(File.ReadAllText(Path.Combine(directory, "owner")) == run, "unknown-cluster");
        await using (var probe = new NpgsqlConnection(connection))
        {
            await probe.OpenAsync(token);
            await LocalCluster.VerifyAsync(run, probe, token);
        }
        Phase = "host-migrations";
        await MigrateAsync(connection, token);
        Phase = "host-certificate";
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=127.0.0.1", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var names = new SubjectAlternativeNameBuilder();
        names.AddIpAddress(IPAddress.Loopback);
        request.CertificateExtensions.Add(names.Build());
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(
            new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") }, false));
        var now = DateTimeOffset.UtcNow;
        using var generated = request.CreateSelfSigned(now.AddMinutes(-1), now.AddMinutes(10));
        // Windows Schannel needs a key container for an HTTPS listener. The imported
        // key is temporary and disposed with its certificate. No trust store is changed.
        using var certificate = TemporaryServerCertificate(generated);

        // No appsettings, user profile or secrets from an ordinary application run.
        var content = Directory.CreateDirectory(Path.Combine(directory, "content")).FullName;
        Environment.SetEnvironmentVariable("ASPNETCORE_TEST_CONTENTROOT_ENIXFIT_API", content);
        Environment.SetEnvironmentVariable("DOTNET_ENVIRONMENT", Environments.Development);
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", Environments.Development);
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", connection);
        Directory.SetCurrentDirectory(content);
        Phase = "host-kestrel";
        await using var app = new Api(connection);
        app.UseKestrel(options => options.Listen(IPAddress.Loopback, LocalCluster.ApiPort,
            listener => listener.UseHttps(certificate)));
        app.StartServer();
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>();
        Guard.That(addresses?.Addresses.SingleOrDefault() == LocalCluster.Origin, "unexpected-bind");
        Console.WriteLine("READY " + certificate.GetCertHashString(HashAlgorithmName.SHA256));
        await Console.Out.FlushAsync(token);
        // EOF from the parent also shuts the host down after a controller crash.
        await Console.In.ReadLineAsync(token);
        return 0;
    }

    private static X509Certificate2 TemporaryServerCertificate(X509Certificate2 generated)
    {
        var passphrase = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var buffer = generated.Export(X509ContentType.Pkcs12, passphrase);
        try
        {
            return X509CertificateLoader.LoadPkcs12(buffer, passphrase, OperatingSystem.IsWindows()
                ? X509KeyStorageFlags.DefaultKeySet : X509KeyStorageFlags.EphemeralKeySet);
        }
        finally { CryptographicOperations.ZeroMemory(buffer); }
    }

    public async ValueTask DisposeAsync()
    {
        if (child == null) return;
        using (child)
        {
            if (!child.HasExited)
            {
                child.StandardInput.Close();
                using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(12));
                try { await child.WaitForExitAsync(stop.Token); }
                catch (OperationCanceledException)
                {
                    if (!child.HasExited) child.Kill();
                    await child.WaitForExitAsync();
                    throw new CheckFailed("host-stop-timeout");
                }
            }
            if (stderr != null) await stderr;
            if (ready) Guard.That(child.ExitCode == 0, "host-child-failed");
        }
    }
}
