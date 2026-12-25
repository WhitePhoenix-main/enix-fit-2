using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EnixFit.Body;
using EnixFit.Coaching;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Social;
using EnixFit.Training;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;
using static EnixFit.Api.Tests.WorkoutTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static async Task<string> EntryTextAsync(ZipArchive zip, string name, CancellationToken token)
    {
        using var entry = zip.GetEntry(name)!.Open();
        using var reader = new StreamReader(entry, Encoding.UTF8);
        return await reader.ReadToEndAsync(token);
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task I03_ArchiveContainsOnlyOwnerDataAndAllCompletedAndActiveSessions() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            var a = f.Owner;
            var b = f.Peer;
            await a.SaveAsync<Profile>("profile", new UpdateProfile("Owner One", "en", "light", "lb", "UTC"), ct);
            await b.SaveAsync<Profile>("profile", new UpdateProfile("Secret Other", "ru", "dark", "kg", "UTC"), ct);
            var custom = await a.SaveAsync<Exercise>("exercises",
                new NewExercise("Own exercise", "back", "machine", "pull", "total", "personal cue"), ct);
            await a.SaveAsync<ExerciseNote>($"exercises/{custom.Id}/note", new SaveNote("Own note"), ct);
            await b.SaveAsync<Exercise>("exercises",
                new NewExercise("Secret Other", "back", "machine", "pull", "total", ""), ct);
            await a.SaveAsync<Gym>("gyms", new NewGym("Home", [new GymItem("dumbbell", "kg", [5, 10])]), ct);
            var movement = (await a.ReadAsync(ct)).Exercises.First(e => e.Load == "bodyweight");
            var ownedPlan = await ApplyProgramAsync(a, Publish(ExamplePlan(movement)), ct);
            await SelectPrimaryAsync(a, new(Guid.NewGuid(), 0, ownedPlan.Id), ct);
            await ApplyProgramAsync(a, Publish(ownedPlan.Plan with { Name = "Updated plan" }, ownedPlan), ct);
            await BefriendAsync(a, b, ct);
            await ApplySocialAsync(b, SocialAction((await SocialAsync(b, ct)).Revision, "visibility") with
            {
                ShowName = true
            }, ct);
            var link = await ConnectCoachAsync(b, a, ct);
            var source = await ApplyProgramAsync(b, Publish(ExamplePlan(movement)), ct);
            await SelectPrimaryAsync(b, new(Guid.NewGuid(), 0, source.Id), ct);
            var taken = await AssignCoachAsync(b, a, link, source.Id, 1, ct);
            var assigned = Assert.Single(await ProgramsAsync(a, ct), item => item.Id == taken.CopyId);
            var opened = await ApplyWorkoutAsync(a, Launch(assigned), ct);
            var done = await ApplyWorkoutAsync(a, Complete(opened), ct);
            foreach (var actor in new[] { b, a })
            {
                var comment = CoachAction((await CoachBookAsync(actor, ct)).Revision, "comment", link,
                    version: done.Revision) with
                {
                    WorkoutId = done.Id,
                    Text = actor == b ? "Secret Other" : "Own feedback"
                };
                await ApplyCoachAsync(actor, comment, ct);
            }
            var value = await MeasurementsAsync(a, ct, RecordValue(0));
            var goals = await MeasurementsAsync(a, ct, RecordValue(value.Revision, value: 80) with
            {
                Action = "setGoal",
                Date = null
            });
            var upload = PhotoTests.Squares() with { BaseRevision = goals.Revision };
            var photo = Assert.Single((await SavePhotoAsync(a, upload, ct)).Photos);
            var peerImage = Assert.Single((await SavePhotoAsync(b, PhotoTests.Squares(), ct)).Photos);
            var set = ExampleSet() with { Reps = 3, Done = true, Notes = "=SUM(1,2)" };
            var skipped = ExampleSet() with { Skipped = true, Notes = "Explicitly skipped" };
            var entry = new WorkoutEntry(Guid.NewGuid(), movement.Id, 0, "Training note", [set, skipped]);
            for (var i = 0; i < 50; i++)
            {
                var current = await ApplyWorkoutAsync(a, Start(), ct);
                await ApplyWorkoutAsync(a, Next(current, "finish", current.Data with { Entries = [entry] }), ct);
            }
            var active = await ApplyWorkoutAsync(a, Start(), ct);
            Assert.Equal(50, (await LogAsync(a, ct)).History.Length);
            using var response = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/zip", response.Content.Headers.ContentType!.MediaType);
            Assert.Equal("attachment", response.Content.Headers.ContentDisposition!.DispositionType);
            await using var content = new MemoryStream(await response.Content.ReadAsByteArrayAsync(ct));
            using var zip = new ZipArchive(content, ZipArchiveMode.Read);
            var photoPath = $"photos/{photo.Id:D}.png";
            Assert.Equal(new[] { "manifest.json", "profile.json", "library.json", "training.json", "workouts.csv",
                "programs.json", "progression.json", "social.json", "coaching.json", "body.json", photoPath }.Order(),
                zip.Entries.Select(e => e.FullName).Order());
            using var manifest = JsonDocument.Parse(await EntryTextAsync(zip, "manifest.json", ct));
            Assert.Equal(52, manifest.RootElement.GetProperty("sessions").GetInt32());
            Assert.Equal(51, manifest.RootElement.GetProperty("csv").GetProperty("exportedSets").GetInt32());
            Assert.Equal(50, manifest.RootElement.GetProperty("csv").GetProperty("omittedSets").GetInt32());
            var library = await EntryTextAsync(zip, "library.json", ct);
            Assert.Contains("Own exercise", library);
            Assert.Contains("Own note", library);
            Assert.Contains("dumbbell", library);
            var plans = await EntryTextAsync(zip, "programs.json", ct);
            using var selected = JsonDocument.Parse(plans);
            Assert.Equal(ownedPlan.Id, selected.RootElement.GetProperty("primaryProgramId").GetGuid());
            Assert.Equal(1, selected.RootElement.GetProperty("primaryRevision").GetInt32());
            Assert.Contains("Updated plan", plans);
            Assert.Contains(ownedPlan.Id.ToString(), plans);
            var journal = await EntryTextAsync(zip, "training.json", ct);
            Assert.Contains(done.Id.ToString(), journal);
            Assert.Contains(active.Id.ToString(), journal);
            Assert.Contains("=SUM(1,2)", journal);
            Assert.Contains("\"skipped\":true", journal);
            Assert.Contains(skipped.Notes, journal);
            var csv = await EntryTextAsync(zip, "workouts.csv", ct);
            Assert.DoesNotContain(skipped.Notes, csv);
            Assert.Contains("\"txt:=SUM(1,2)\"", csv);
            Assert.DoesNotContain("\"=SUM(1,2)\"", csv);
            var body = await EntryTextAsync(zip, "body.json", ct);
            Assert.Contains("75.123", body);
            Assert.Contains("\"value\":80", body);
            Assert.Contains("Own feedback", await EntryTextAsync(zip, "coaching.json", ct));
            Assert.Contains(f.Credentials.Email, await EntryTextAsync(zip, "profile.json", ct));
            await using var pixels = new MemoryStream();
            await using (var file = zip.GetEntry(photoPath)!.Open())
                await file.CopyToAsync(pixels, ct);
            PhotoTests.VerifyPng(upload, pixels.ToArray());
            foreach (var file in zip.Entries.Where(item => item.FullName != photoPath))
            {
                var text = await EntryTextAsync(zip, file.FullName, ct);
                foreach (var secret in new[] { "Secret Other", b.Id.ToString(), peerImage.Id.ToString(),
                    source.Id.ToString(), f.Credentials.Password, f.Cookie, a.Csrf, "objectKey", "securityStamp",
                    "fingerprint", "passwordHash", "SessionIdCookie" })
                    Assert.DoesNotContain(secret, text, StringComparison.OrdinalIgnoreCase);
                foreach (var key in f.Storage.Files.Keys) Assert.DoesNotContain(key, text);
            }
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ArchiveOverBudgetReturnsNoPartialData() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            using var response = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
            Assert.Null(response.Content.Headers.ContentDisposition);
            Assert.Contains("payload_too_large", await response.Content.ReadAsStringAsync(ct));
        }, services => services.AddSingleton(new ArchiveLimit(64)));

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ArchiveFailsClosedWhenAnyPhotoIsMissingAndCanBeRetried() =>
        WithPrivacyAsync(async (f, ct) =>
        {
            await SavePhotoAsync(f.Owner, PhotoTests.Squares(), ct);
            f.Storage.Enabled = false;
            using var denied = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, denied.StatusCode);
            Assert.Null(denied.Content.Headers.ContentDisposition);
            Assert.Contains("media_unavailable", await denied.Content.ReadAsStringAsync(ct));
            f.Storage.Enabled = true;
            using var retry = await f.DownloadAsync(ct);
            Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        });

    private sealed class SlowPhotos : IPhotoObjects
    {
        private readonly PhotoTestObjects storage = new();
        public bool Enabled => true;
        public TaskCompletionSource Reading { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Resume { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task PutAsync(string key, byte[] ciphertext, CancellationToken token) =>
            storage.PutAsync(key, ciphertext, token);

        public Task DeleteAsync(string key, CancellationToken token) => storage.DeleteAsync(key, token);

        public async Task<byte[]> GetAsync(string key, CancellationToken token)
        {
            Reading.TrySetResult();
            await Resume.Task.WaitAsync(TimeSpan.FromSeconds(10), token);
            return await storage.GetAsync(key, token);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task SessionRevokedWhileReadingPhotosCannotReceiveCompletedArchive()
    {
        var storage = new SlowPhotos();
        return WithPrivacyAsync(async (f, ct) =>
        {
            await SavePhotoAsync(f.Owner, PhotoTests.Squares(), ct);
            var export = f.DownloadAsync(ct);
            await storage.Reading.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
            try
            {
                using var another = await f.DownloadAsync(ct);
                Assert.Equal(HttpStatusCode.TooManyRequests, another.StatusCode);
                await f.DeleteAsync(ct);
            }
            finally
            {
                storage.Resume.TrySetResult();
            }
            using var denied = await export;
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            Assert.Null(denied.Content.Headers.ContentDisposition);
        }, services => services.AddSingleton<IPhotoObjects>(storage));
    }
}
