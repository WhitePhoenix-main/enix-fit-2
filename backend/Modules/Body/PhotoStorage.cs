using System.Net;
using System.Security.Cryptography;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace EnixFit.Body;

// Only opaque keys and protected data cross this boundary.
internal interface IPhotoObjects
{
    bool Enabled { get; }
    Task PutAsync(string key, byte[] ciphertext, CancellationToken token);
    Task<byte[]> GetAsync(string key, CancellationToken token);
    Task DeleteAsync(string key, CancellationToken token);
}

internal sealed class PhotoStorage(IPhotoObjects objects, IDataProtectionProvider protection) : IPhotoAvailability
{
    public bool Enabled => objects.Enabled;
    public static string NewKey() => "body/" + RandomNumberGenerator.GetHexString(64, lowercase: true);

    private IDataProtector For(BodyPhotoRow row) => protection.CreateProtector(
        "EnixFit.Body.Photos.v1", row.OwnerId.ToString("N"), row.Id.ToString("N"));

    public Task SaveAsync(BodyPhotoRow row, PhotoUpload upload, CancellationToken token) =>
        GuardAsync(row.ObjectKey, async ct =>
        {
            var png = PhotoPng.Encode(upload);
            try
            {
                await objects.PutAsync(row.ObjectKey, For(row).Protect(png), ct);
                return true;
            }
            finally
            {
                CryptographicOperations.ZeroMemory(png);
            }
        }, token);

    public Task<byte[]> ReadAsync(BodyPhotoRow row, CancellationToken token) =>
        GuardAsync(row.ObjectKey, async ct => For(row).Unprotect(await objects.GetAsync(row.ObjectKey, ct)), token);

    public Task RemoveAsync(string key, CancellationToken token) =>
        GuardAsync(key, async ct =>
        {
            await objects.DeleteAsync(key, ct);
            return true;
        }, token);

    private async Task<T> GuardAsync<T>(string key, Func<CancellationToken, Task<T>> action, CancellationToken token)
    {
        if (!Enabled || key.Length != 69 || !key.StartsWith("body/", StringComparison.Ordinal) ||
            key.AsSpan(5).ContainsAnyExcept("0123456789abcdef")) throw new BodyFault(503, "photo_unavailable");
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(token);
        limit.CancelAfter(TimeSpan.FromSeconds(15));
        try
        {
            return await action(limit.Token);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            throw new OperationCanceledException(token);
        }
        catch (Exception)
        {
            // Neither diagnostics nor HTTP responses should disclose a provider's request or object key.
            throw new BodyFault(503, "photo_unavailable");
        }
    }
}

internal sealed class PhotoS3 : IPhotoObjects, IDisposable
{
    private readonly AmazonS3Client? client;
    private readonly string? bucket;
    public bool Enabled => client != null;

    public PhotoS3(IConfiguration configuration, IHostEnvironment environment)
    {
        var settings = configuration.GetSection("BodyPhotos");
        bucket = settings["Bucket"];
        var access = settings["AccessKey"];
        var secret = settings["SecretKey"];
        if (!ValidEndpoint(settings["Endpoint"], environment.IsDevelopment(), out var endpoint) ||
            bucket is not { Length: >= 3 and <= 63 } || bucket.Any(c => !char.IsAsciiLetterLower(c) &&
                !char.IsAsciiDigit(c) && c is not ('-' or '.')) ||
            !char.IsAsciiLetterOrDigit(bucket[0]) || !char.IsAsciiLetterOrDigit(bucket[^1]) ||
            bucket.Contains("..", StringComparison.Ordinal) || string.IsNullOrWhiteSpace(access) ||
            string.IsNullOrWhiteSpace(secret) || access.Any(char.IsControl) || secret.Any(char.IsControl)) return;

        client = new AmazonS3Client(new BasicAWSCredentials(access, secret), new AmazonS3Config
        {
            ServiceURL = endpoint,
            ForcePathStyle = true,
            AuthenticationRegion = "us-east-1",
            AuthSchemePreference = ["sigv4"],
            RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
            ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
            MaxErrorRetry = 0,
            LogResponse = false,
            LogMetrics = false
        });
    }

    internal static bool ValidEndpoint(string? value, bool development, out string endpoint)
    {
        endpoint = "";
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || !uri.IsWellFormedOriginalString() ||
            uri.UserInfo.Length != 0 || uri.AbsolutePath != "/" || uri.Query.Length != 0 ||
            uri.Fragment.Length != 0 || uri.Host.Length == 0 || uri.Port <= 0 ||
            !(uri.Scheme == "https" || development && uri.Scheme == "http" &&
                (uri.Host == "localhost" || IPAddress.TryParse(uri.Host, out var host) && IPAddress.IsLoopback(host))))
            return false;
        endpoint = uri.GetLeftPart(UriPartial.Authority);
        return true;
    }

    private AmazonS3Client Client => client ?? throw new BodyFault(503, "photo_unavailable");

    public async Task PutAsync(string key, byte[] ciphertext, CancellationToken token)
    {
        using var input = new MemoryStream(ciphertext, writable: false);
        await Client.PutObjectAsync(new PutObjectRequest
        {
            BucketName = bucket,
            Key = key,
            ContentType = "application/octet-stream",
            InputStream = input,
            UseChunkEncoding = false
        }, token);
    }

    public async Task<byte[]> GetAsync(string key, CancellationToken token)
    {
        using var response = await Client.GetObjectAsync(new GetObjectRequest { BucketName = bucket, Key = key }, token);
        // The largest permitted image, including filter bytes, zlib overhead and protection, fits in 5 MiB.
        if (response.ContentLength is <= 0 or > 5 * 1024 * 1024) throw new InvalidDataException();
        var bytes = new byte[response.ContentLength];
        await response.ResponseStream.ReadExactlyAsync(bytes, token);
        return bytes;
    }

    public async Task DeleteAsync(string key, CancellationToken token)
    {
        try
        {
            await Client.DeleteObjectAsync(new DeleteObjectRequest { BucketName = bucket, Key = key }, token);
        }
        catch (AmazonS3Exception missing) when (missing.StatusCode == HttpStatusCode.NotFound &&
            missing.ErrorCode == "NoSuchKey")
        {
            // A previous attempt may already have succeeded. A missing bucket remains an error.
        }
    }

    public void Dispose() => client?.Dispose();
}
