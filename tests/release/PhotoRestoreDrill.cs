using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using EnixFit.Body;
using EnixFit.Load;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace EnixFit.ReleaseDrill;

internal sealed record PhotoRestoreResult(int PngBytes, int ProtectedBytes, int RestoredKeys,
    bool CiphertextMatched, bool PngMatched, bool MissingKeyRejected, long RestoreMilliseconds,
    bool SyntheticDeletionReplayed, bool RestoredObjectRemoved, bool OriginalObjectPreserved);

internal static class PhotoRestoreDrill
{
    private const int Port = 55914;
    private const string Endpoint = "http://127.0.0.1:55914";
    private static readonly Type Storage = BodyType("PhotoStorage");
    private static readonly Type Objects = BodyType("IPhotoObjects");
    private static readonly Type Fault = BodyType("BodyFault");

    private static Type BodyType(string name) =>
        typeof(PhotoModule).Assembly.GetType("EnixFit.Body." + name, throwOnError: true)!;

    private sealed class Rejected(string code) : InvalidOperationException("photo-" + code);

    private static void Check(bool success, string code)
    {
        if (!success) throw new Rejected(code);
    }

    private static bool Plain(string directory) => Directory.Exists(directory) &&
        !File.GetAttributes(directory).HasFlag(FileAttributes.ReparsePoint);

    private static string NewDirectory(string parent, string name)
    {
        var path = Path.Combine(parent, name);
        Check(Plain(parent) && !Path.Exists(path), "directory-in-use");
        Directory.CreateDirectory(path);
        Check(Plain(path), "unexpected-directory");
        return path;
    }

    // Only the private, marked run created by the release harness may receive disposable keys.
    private static string Prepare(string directory, string rclone)
    {
        var local = Path.GetFullPath(".local");
        var root = Path.GetDirectoryName(directory)!;
        var id = Path.GetFileName(directory);
        var marker = Path.Combine(directory, "owner");
        Check(Plain(local) && Path.GetDirectoryName(root) == local && Plain(root) && Plain(directory) &&
            Guid.TryParseExact(id, "N", out _) && File.Exists(marker) &&
            !File.GetAttributes(marker).HasFlag(FileAttributes.ReparsePoint) &&
            File.ReadAllText(marker) == id, "unowned-run");
        var platform = OperatingSystem.IsWindows() ? "windows" : "linux";
        var tool = Path.Combine(local, "photos", "rclone-v1.76.1-" + platform + "-amd64");
        var expected = Path.Combine(tool, OperatingSystem.IsWindows() ? "rclone.exe" : "rclone");
        Check(Plain(Path.Combine(local, "photos")) && Plain(tool) && rclone == expected && File.Exists(rclone) &&
            !File.GetAttributes(rclone).HasFlag(FileAttributes.ReparsePoint), "requires-local-rclone");
        using var probe = new TcpListener(IPAddress.Loopback, Port) { ExclusiveAddressUse = true };
        probe.Start(1);
        return NewDirectory(directory, "photo-drill");
    }

    private static Process Start(string rclone, string objects, string access, string secret)
    {
        var start = new ProcessStartInfo(rclone)
        {
            WorkingDirectory = objects,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        start.Environment.Clear();
        foreach (var name in new[] { "SystemRoot", "WINDIR", "LANG" })
            if (Environment.GetEnvironmentVariable(name) is { } value) start.Environment[name] = value;
        foreach (var name in new[] { "HOME", "USERPROFILE", "APPDATA", "TEMP", "TMP", "TMPDIR" })
            start.Environment[name] = Path.GetDirectoryName(objects)!;
        start.Environment["RCLONE_AUTH_KEY"] = "\"" + access + "," + secret + "\"";
        foreach (var argument in new[] { "serve", "s3", objects, "--config", "", "--addr", "127.0.0.1:55914",
            "--log-level", "ERROR" }) start.ArgumentList.Add(argument);
        return Process.Start(start) ?? throw new InvalidOperationException("photo-start");
    }

    private static async Task WaitAsync(Process child, CancellationToken token)
    {
        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false });
        using var waiting = CancellationTokenSource.CreateLinkedTokenSource(token);
        waiting.CancelAfter(TimeSpan.FromSeconds(10));
        while (true)
        {
            Check(!child.HasExited, "server-exited");
            try
            {
                using var response = await http.GetAsync(Endpoint + "/", HttpCompletionOption.ResponseHeadersRead,
                    waiting.Token);
                Check(response.StatusCode == HttpStatusCode.Forbidden && !child.HasExited, "anonymous-access");
                return;
            }
            catch (HttpRequestException)
            {
                await Task.Delay(100, waiting.Token);
            }
        }
    }

    private sealed class LocalEnvironment(string directory) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "EnixFit.ReleaseDrill";
        public string ContentRootPath { get; set; } = directory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static ServiceProvider Provider(string directory, string bucket, string keys, string app,
        string access, string secret)
    {
        var settings = new ConfigurationManager();
        settings["BodyPhotos:Endpoint"] = Endpoint;
        settings["BodyPhotos:Bucket"] = bucket;
        settings["BodyPhotos:AccessKey"] = access;
        settings["BodyPhotos:SecretKey"] = secret;
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(settings);
        services.AddSingleton<IHostEnvironment>(new LocalEnvironment(directory));
        services.AddLogging();
        services.AddDataProtection().SetApplicationName(app).PersistKeysToFileSystem(new DirectoryInfo(keys));
        services.AddPhotoModule();
        return services.BuildServiceProvider();
    }

    // Resolve the Release assembly's internal services and use only their public members.
    // No alternative codec, purpose string or encryption implementation is embedded in this drill.
    private static T Call<T>(Type type, object? target, string name, params object[] args) =>
        (T)type.GetMethod(name)!.Invoke(target, args)!;

    internal static string? Failure(Exception error) => error is Rejected ? error.Message : null;
    internal static string NewKey() => Call<string>(Storage, null, "NewKey");
    private static object Metadata(PhotoLink photo)
    {
        var type = BodyType("BodyPhotoRow");
        var row = Activator.CreateInstance(type)!;
        type.GetProperty("OwnerId")!.SetValue(row, photo.Owner);
        type.GetProperty("Id")!.SetValue(row, photo.Id);
        type.GetProperty("ObjectKey")!.SetValue(row, photo.ObjectKey);
        type.GetProperty("Date")!.SetValue(row, photo.Date);
        type.GetProperty("Width")!.SetValue(row, photo.Width);
        type.GetProperty("Height")!.SetValue(row, photo.Height);
        return row;
    }

    private static Task<byte[]> GetAsync(ServiceProvider provider, string key, CancellationToken token) =>
        Call<Task<byte[]>>(Objects, provider.GetRequiredService(Objects), "GetAsync", key, token);

    private static Task<byte[]> ReadAsync(ServiceProvider provider, object row, CancellationToken token) =>
        Call<Task<byte[]>>(Storage, provider.GetRequiredService(Storage), "ReadAsync", row, token);

    private static int CopyKeys(string source, string destination)
    {
        Check(Plain(source) && Plain(destination), "key-directory");
        var files = new DirectoryInfo(source).GetFiles("key-*.xml");
        Check(files.Length > 0, "missing-key-files");
        foreach (var file in files)
        {
            Check(!file.Attributes.HasFlag(FileAttributes.ReparsePoint), "key-link");
            File.Copy(file.FullName, Path.Combine(destination, file.Name));
        }
        return files.Length;
    }

    private static async Task<PhotoRestoreResult> ExerciseAsync(LocalCluster cluster, string directory, string objects, string scope,
        string access, string secret, PhotoLink link, Func<Task<PhotoLink>> restore, Action<string> phase, CancellationToken token)
    {
        var source = "source-" + scope;
        var restored = "restore-" + scope;
        var app = "EnixFit.ReleaseDrill." + scope;
        var sourceKeys = NewDirectory(directory, "source-keys");
        var savedKeys = NewDirectory(directory, "saved-keys");
        var restoredKeys = NewDirectory(directory, "restored-keys");
        var unrelatedKeys = NewDirectory(directory, "unrelated-keys");
        var backup = Path.Combine(directory, "protected-object.bin");

        // Synthetic RGB pixels only. NewKey is the same opaque identifier as in PhotoModule.UploadAsync.
        var photo = new PhotoUpload(Guid.NewGuid(), 0, link.Date, link.Width, link.Height,
            [0, 0, 0, 128, 128, 128, 255, 255, 255, 12, 34, 56]);
        var expected = Call<byte[]>(BodyType("PhotoPng"), null, "Encode", photo);
        var key = link.ObjectKey;
        Check(key.Length == 69 && key.StartsWith("body/", StringComparison.Ordinal) &&
            key[5..].All(char.IsAsciiHexDigit), "key-format");
        var row = Metadata(link);
        byte[] ciphertext;
        phase("source");
        using (var original = Provider(directory, source, sourceKeys, app, access, secret))
        {
            await Call<Task>(Storage, original.GetRequiredService(Storage), "SaveAsync", row, photo, token);
            ciphertext = await GetAsync(original, key, token);
            Check(ciphertext.Length > expected.Length &&
                File.Exists(Path.Combine(objects, source, key)), "source-object");
            var baseline = await ReadAsync(original, row, token);
            Check(baseline.SequenceEqual(expected), "source-png");
        }
        phase("backup");
        await File.WriteAllBytesAsync(backup, ciphertext, token);
        var count = CopyKeys(sourceKeys, savedKeys);
        phase("sql");
        var restoredLink = await restore();
        Check(restoredLink == link, "restored-link");
        row = Metadata(restoredLink);
        key = restoredLink.ObjectKey;
        phase("restore");
        var start = Stopwatch.GetTimestamp();
        Check(CopyKeys(savedKeys, restoredKeys) == count, "key-restore");
        var saved = await File.ReadAllBytesAsync(backup, token);
        using (var destination = Provider(directory, restored, restoredKeys, app, access, secret))
        {
            await Call<Task>(Objects, destination.GetRequiredService(Objects), "PutAsync", key, saved, token);
            var received = await GetAsync(destination, key, token);
            Check(received.SequenceEqual(ciphertext) &&
                File.Exists(Path.Combine(objects, restored, key)), "restored-object");
            var png = await ReadAsync(destination, row, token);
            Check(png.SequenceEqual(expected), "restored-png");
        }
        var elapsed = (long)Stopwatch.GetElapsedTime(start).TotalMilliseconds;

        // Only the key directory changes. The same bucket and credentials must still read the exact bytes.
        phase("missing-key");
        using var missing = Provider(directory, restored, unrelatedKeys, app, access, secret);
        Check((await GetAsync(missing, key, token)).SequenceEqual(ciphertext), "object-before-key-test");
        try
        {
            await ReadAsync(missing, row, token);
        }
        catch (Exception ex) when (ex.GetType() == Fault && ex.Message == "photo_unavailable" &&
            Fault.GetProperty("Status")!.GetValue(ex) is 503)
        {
            Check((await GetAsync(missing, key, token)).SequenceEqual(ciphertext), "object-after-key-test");
            // No host or background service runs while the restored snapshot is quarantined.
            phase("replay");
            await DeletionReplay.CheckAsync(cluster, restoredLink, missing.GetRequiredService<IConfiguration>(), token);
            Check(!File.Exists(Path.Combine(objects, restored, key)) &&
                File.Exists(Path.Combine(objects, source, key)), "bucket-isolation");
            using var unchanged = Provider(directory, source, sourceKeys, app, access, secret);
            Check((await GetAsync(unchanged, key, token)).SequenceEqual(ciphertext), "original-changed");
            return new(expected.Length, ciphertext.Length, count, true, true, true, elapsed, true, true, true);
        }
        throw new Rejected("key-not-required");
    }

    internal static async Task<PhotoRestoreResult> RunAsync(LocalCluster cluster, string rclonePath, PhotoLink link, Func<Task<PhotoLink>> restore,
        CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var phase = "prepare";
        try
        {
            var tool = Path.GetFullPath(rclonePath);
            var directory = Prepare(Path.GetFullPath(cluster.DirectoryPath), tool);
            var objects = NewDirectory(directory, "objects");
            var scope = Guid.NewGuid().ToString("N");
            NewDirectory(objects, "source-" + scope);
            NewDirectory(objects, "restore-" + scope);
            var access = Convert.ToHexString(RandomNumberGenerator.GetBytes(10));
            var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            phase = "server";
            using var child = Start(tool, objects, access, secret);
            var stdout = Task.CompletedTask;
            var stderr = Task.CompletedTask;
            try
            {
                stdout = child.StandardOutput.BaseStream.CopyToAsync(Stream.Null);
                stderr = child.StandardError.BaseStream.CopyToAsync(Stream.Null);
                await WaitAsync(child, token);
                phase = "roundtrip";
                var result = await ExerciseAsync(cluster, directory, objects, scope, access, secret, link, restore, next => phase = next, token);
                Check(!child.HasExited, "server-exited");
                return result;
            }
            finally
            {
                if (!child.HasExited) child.Kill();
                await child.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10));
                await Task.WhenAll(stdout, stderr).WaitAsync(TimeSpan.FromSeconds(5));
            }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            throw new OperationCanceledException(token);
        }
        catch (Rejected) { throw; }
        catch (Exception) when (phase is "sql" or "replay") { throw; }
        catch (Exception)
        {
            // Provider and subprocess diagnostics can contain object names or authentication data.
            throw new Rejected(phase + "-failed");
        }
    }
}
