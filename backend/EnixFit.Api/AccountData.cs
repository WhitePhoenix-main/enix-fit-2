using System.Data.Common;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using EnixFit.Billing;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using EnixFit.Social;
using EnixFit.Training;

namespace EnixFit.Api;

public sealed record ArchiveLimit(int Bytes);

internal sealed class AccountData(IExercisesData library, ITrainingArchive training, IProgramsData programs,
    IProgressionData progression, IBodyData body, ISocialData social, ICoachingData coaching, ArchiveLimit limit,
    BillingData billing, IEntitlements access)
    : IAccountData
{
    public async Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token)
    {
        // Acquire the two existing writer locks in the same order during suspension and restoration.
        await social.SetSuspensionAsync(tx, owner, suspended, token);
        await coaching.SetSuspensionAsync(tx, owner, suspended, token);
        await billing.SetSuspensionAsync(tx, owner, suspended, token);
    }

    public Task QueuePhotosAsync(DbTransaction tx, Guid owner, CancellationToken token) =>
        body.QueuePhotosAsync(tx, owner, token);

    public async Task<Stream> ExportAsync(DbTransaction tx, Profile profile, DateTimeOffset now, CancellationToken token)
    {
        var owner = profile.Id;
        var budget = new Budget(limit.Bytes);
        var files = new List<string>();
        var archive = new MemoryStream();
        try
        {
            // Complete the ZIP in memory before returning it. No partially written download
            // when an object is missing, a read fails, or the uncompressed size exceeds the cap.
            using (var zip = new ZipArchive(archive, ZipArchiveMode.Create, leaveOpen: true))
            {
                async Task AddAsync(string name, Func<Stream, Task> write)
                {
                    token.ThrowIfCancellationRequested();
                    files.Add(name);
                    var entry = zip.CreateEntry(name, CompressionLevel.Fastest);
                    await using var target = entry.Open();
                    await using var bounded = new LimitedEntry(target, budget);
                    await write(bounded);
                }

                Task AddJsonAsync<T>(string name, T data) =>
                    AddAsync(name, stream => JsonSerializer.SerializeAsync(stream, data, JsonSerializerOptions.Web, token));

                await billing.JoinAsync(tx, token);
                await AddJsonAsync("profile.json", profile with { Entitlements = await access.GetAsync(owner, token) });
                await AddAsync("library.json", stream => library.WriteAsync(tx, owner, stream, token));
                var log = await training.ReadAsync(tx, owner, budget.Remaining, token);
                await AddJsonAsync("training.json", new { log.Sessions });
                try { await AddAsync("workouts.csv", stream => stream.WriteAsync(log.Csv, token).AsTask()); }
                finally { CryptographicOperations.ZeroMemory(log.Csv); }
                await AddAsync("programs.json", stream => programs.WriteAsync(tx, owner, stream, token));
                await AddAsync("progression.json", stream => progression.WriteAsync(tx, owner, stream, token));
                await AddAsync("social.json", stream => social.WriteAsync(tx, owner, stream, token));
                await AddAsync("coaching.json", stream => coaching.WriteAsync(tx, owner, stream, token));
                await AddAsync("body.json", stream => body.WriteAsync(tx, owner, stream, token));
                try
                {
                    await body.WritePhotosAsync(tx, owner, (id, png) => AddAsync($"photos/{id:D}.png",
                        stream => stream.WriteAsync(png, token).AsTask()), token);
                }
                catch (BodyMediaUnavailableException)
                {
                    throw new MediaUnavailableException();
                }
                await AddJsonAsync("manifest.json", new
                {
                    Format = "enix-fit",
                    Version = 1,
                    CreatedAt = now,
                    Encoding = "UTF-8",
                    Files = files.ToArray(),
                    Sessions = log.Sessions.Length,
                    Csv = new { log.ExportedSets, log.OmittedSets },
                    Exclusions = new[] { "localOnly", "credentials", "receipts", "invitationCodes",
                        "otherParticipants", "derivedAnalytics" }
                });
            }
            archive.Position = 0;
            return archive;
        }
        catch
        {
            archive.Dispose();
            throw;
        }
    }

    private sealed class Budget(int bytes)
    {
        public int Remaining { get; private set; } = bytes;
        public void Take(int count)
        {
            if (count > Remaining) throw new InvalidDataException();
            Remaining -= count;
        }
    }

    // Count original payload bytes before compression, across every archive member.
    private sealed class LimitedEntry(Stream target, Budget budget) : Stream
    {
        public override bool CanRead => false;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Flush() => target.Flush();

        public override void Write(byte[] buffer, int offset, int count)
        {
            budget.Take(count);
            target.Write(buffer, offset, count);
        }

        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken token = default)
        {
            budget.Take(buffer.Length);
            return target.WriteAsync(buffer, token);
        }
    }
}
