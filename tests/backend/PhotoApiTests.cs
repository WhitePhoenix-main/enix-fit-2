using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Amazon.S3;
using EnixFit.Body;
using EnixFit.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private const string PhotoBase = "/api/v1/body/photos";
    private const string TestEndpoint = "http://127.0.0.1:55904";
    private const string TestBucket = "enix-fit-test";

    public static bool HasPhotoStorage => HasTestDatabase &&
        Environment.GetEnvironmentVariable("BodyPhotos__Endpoint") == TestEndpoint &&
        Environment.GetEnvironmentVariable("BodyPhotos__Bucket") == TestBucket;

    private static async Task<HttpResponseMessage> PhotoRequestAsync(LibraryOwner actor, object input,
        CancellationToken token, Guid? expected = null, bool csrf = true)
    {
        var path = input switch
        {
            Guid id => $"{PhotoBase}/{id}",
            PhotoChange => PhotoBase + "/operations",
            _ => PhotoBase + "/upload"
        };
        using var request = new HttpRequestMessage(input is Guid ? HttpMethod.Get : HttpMethod.Post, path);
        request.Headers.Add("X-Expected-Actor", (expected ?? actor.Id).ToString());
        if (input is not Guid)
        {
            if (csrf) request.Headers.Add("X-CSRF-TOKEN", actor.Csrf);
            request.Content = input is string json
                ? new StringContent(json, Encoding.UTF8, "application/json")
                : JsonContent.Create(input);
        }
        var response = await actor.Client.SendAsync(request, token);
        Assert.True(response.Headers.CacheControl?.NoStore);
        Assert.Null(response.Headers.Location);
        return response;
    }

    private static async Task<BodyBook> SavePhotoAsync(LibraryOwner actor, object command, CancellationToken token)
    {
        using var response = await PhotoRequestAsync(actor, command, token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadAsStringAsync(token);
        Assert.DoesNotContain("objectKey", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("rgb", json, StringComparison.OrdinalIgnoreCase);
        var book = JsonSerializer.Deserialize<BodyBook>(json, JsonSerializerOptions.Web)!;
        Assert.Equal(actor.Id, book.UserId);
        return book;
    }

    private static async Task WithPhotoOwnersAsync(IPhotoObjects? objects,
        Func<LibraryOwner, LibraryOwner, IServiceProvider, CancellationToken, Task> test)
    {
        var token = TestContext.Current.CancellationToken;
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES"));
        Assert.EndsWith("_test", connection.Database, StringComparison.Ordinal);
        await using var app = new ApiFactory(connection.ConnectionString, Environments.Development, services =>
        {
            if (objects != null) services.AddSingleton(objects);
        });
        await using var scope = app.Services.CreateAsyncScope();
        var services = scope.ServiceProvider;
        if (objects == null)
        {
            Assert.True(HasPhotoStorage);
            var config = services.GetRequiredService<IConfiguration>();
            Assert.Equal(TestBucket, config["BodyPhotos:Bucket"]);
            Assert.Equal(TestEndpoint, config["BodyPhotos:Endpoint"]);
        }
        var store = services.GetRequiredService<IPhotoObjects>();
        if (objects != null) Assert.Same(objects, store);
        var db = services.GetRequiredService<BodyStore>();
        Assert.Equal(connection.Database, db.Database.GetDbConnection().Database);
        await app.Services.MigrateIdentityAsync(token);
        await app.Services.MigrateBodyAsync(token);
        var users = services.GetRequiredService<IdentityStore>();
        var emails = new List<string>();
        var owners = new List<Guid>();
        async Task<LibraryOwner> RegisterAsync(HttpClient client)
        {
            var email = $"{Guid.NewGuid():N}@example.invalid";
            emails.Add(email);
            var csrf = await CsrfAsync(client, token);
            using var response = await SendAsync(client, "auth/register", csrf.Token,
                new { email, password = Guid.NewGuid().ToString("N") }, token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var profile = (await response.Content.ReadFromJsonAsync<Profile>(token))!;
            owners.Add(profile.Id);
            return new(client, profile.Id, (await CsrfAsync(client, token)).Token);
        }
        using var a = Browser(app);
        using var b = Browser(app);
        try
        {
            await test(await RegisterAsync(a), await RegisterAsync(b), services, token);
        }
        finally
        {
            // Only keys created by the two new synthetic users in this disposable database.
            if (store is PhotoTestObjects fake)
            {
                fake.Enabled = true;
                fake.FailDelete = false;
            }
            var keys = await db.Photos.Where(x => owners.Contains(x.OwnerId)).Select(x => x.ObjectKey)
                .Union(db.PhotoDeletes.Where(x => owners.Contains(x.OwnerId)).Select(x => x.ObjectKey))
                .ToArrayAsync(CancellationToken.None);
            foreach (var key in keys)
                await services.GetRequiredService<PhotoStorage>().RemoveAsync(key, CancellationToken.None);
            await db.PhotoDeletes.Where(x => owners.Contains(x.OwnerId)).ExecuteDeleteAsync(CancellationToken.None);
            await users.Users.Where(u => emails.Contains(u.Email!)).ExecuteDeleteAsync(CancellationToken.None);
        }
    }

    [Fact]
    public async Task PrivatePhotoRoutesRequireAuthentication()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development, configure: services =>
            services.AddSingleton<IPhotoObjects>(new PhotoTestObjects { Enabled = false }));
        using var client = Browser(app);
        var actor = new LibraryOwner(client, Guid.NewGuid(), "invalid");
        foreach (var input in new object[] { Guid.NewGuid(), PhotoTests.Squares(),
            new PhotoChange(Guid.NewGuid(), 0, "delete", Guid.NewGuid(), null) })
        {
            using var denied = await PhotoRequestAsync(actor, input, token);
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        }
        using var schema = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", token));
        var paths = schema.RootElement.GetProperty("paths");
        var png = paths.GetProperty(PhotoBase + "/{id}").GetProperty("get").GetProperty("responses")
            .GetProperty("200").GetProperty("content").GetProperty("image/png").GetProperty("schema");
        Assert.Equal("binary", png.GetProperty("format").GetString());
        var models = schema.RootElement.GetProperty("components").GetProperty("schemas");
        var upload = models.GetProperty("PhotoUpload");
        Assert.Equal(6, upload.GetProperty("required").GetArrayLength());
        Assert.Equal("byte", upload.GetProperty("properties").GetProperty("rgb").GetProperty("format").GetString());
        var change = models.GetProperty("PhotoChange");
        Assert.Equal(5, change.GetProperty("required").GetArrayLength());
        Assert.Equal(2, change.GetProperty("properties").GetProperty("action").GetProperty("enum").GetArrayLength());
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task UnsafeUploadsAreRejectedBeforeWritingAnyObject() =>
        WithPhotoOwnersAsync(new PhotoTestObjects(), async (a, b, services, ct) =>
        {
            var valid = PhotoTests.Squares();
            using var missing = await PhotoRequestAsync(a, valid, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, missing.StatusCode);
            using var changed = await PhotoRequestAsync(a, valid, ct, expected: b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, changed.StatusCode);
            using var oversize = await PhotoRequestAsync(a, new string(' ', 7 * 1024 * 1024 + 1), ct);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, oversize.StatusCode);
            var json = JsonSerializer.Serialize(valid, JsonSerializerOptions.Web);
            var id = Guid.NewGuid();
            foreach (var input in new object[]
            {
                "null", "{", "{\"width\":2," + json[1..], "{\"fileName\":\"image.jpg\"," + json[1..],
                json.Replace("\"height\":2", "\"height\":\"2\""),
                json.Replace(Convert.ToBase64String(valid.Rgb), "invalid!"),
                valid with { Width = 0 }, valid with { Height = int.MaxValue },
                valid with { Width = 1281, Height = 1, Rgb = new byte[1281 * 3] },
                valid with { Date = new(1969, 12, 31) }, valid with { Rgb = null! },
                valid with { Rgb = valid.Rgb[..^1] }, valid with { Rgb = [.. valid.Rgb, 1] },
                valid with { BaseRevision = -1 }, valid with { OperationId = Guid.Empty },
                new PhotoChange(Guid.NewGuid(), 0, "editDate", id, null),
                new PhotoChange(Guid.NewGuid(), 0, "delete", id, valid.Date),
                new PhotoChange(Guid.NewGuid(), 0, "editDate", id, new(9999, 1, 1)),
                new PhotoChange(Guid.NewGuid(), 0, "replace", id, null)
            })
            {
                using var bad = await PhotoRequestAsync(a, input, ct);
                Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            }
            var db = services.GetRequiredService<BodyStore>();
            Assert.False(await db.States.AnyAsync(x => x.OwnerId == a.Id, ct));
            Assert.False(await db.PhotoDeletes.AnyAsync(x => x.OwnerId == a.Id, ct));
            Assert.Empty(((PhotoTestObjects)services.GetRequiredService<IPhotoObjects>()).Files);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task StorageFailureLeavesNoVisibleUploadAndDoesNotPreventAccessRevocation() =>
        WithPhotoOwnersAsync(new PhotoTestObjects(), async (a, _, services, ct) =>
        {
            var db = services.GetRequiredService<BodyStore>();
            var objects = Assert.IsType<PhotoTestObjects>(services.GetRequiredService<IPhotoObjects>());
            var cleanup = services.GetRequiredService<PhotoCleanup>();
            async Task DrainAsync()
            {
                var due = DateTimeOffset.UtcNow.AddMinutes(-1);
                var pending = db.PhotoDeletes.AsNoTracking().Where(p => p.OwnerId == a.Id);
                await pending.ExecuteUpdateAsync(set => set.SetProperty(p => p.DueAt, due), ct);
                await cleanup.TryRemoveAsync(await pending.SingleAsync(ct), ct);
                Assert.False(await pending.AnyAsync(ct));
            }

            var upload = PhotoTests.Squares();
            objects.Enabled = false;
            using var disabled = await PhotoRequestAsync(a, upload, ct);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, disabled.StatusCode);
            Assert.False(await db.PhotoDeletes.AnyAsync(p => p.OwnerId == a.Id, ct));
            objects.Enabled = true;
            objects.FailAfterPut = true;
            using var failed = await PhotoRequestAsync(a, upload, ct);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, failed.StatusCode);
            Assert.DoesNotContain("Synthetic", await failed.Content.ReadAsStringAsync(ct));
            Assert.Single(objects.Files);
            Assert.False(await db.States.AnyAsync(p => p.OwnerId == a.Id, ct));
            Assert.False(await db.Operations.AnyAsync(p => p.OwnerId == a.Id, ct));
            Assert.False(await db.Photos.AnyAsync(p => p.OwnerId == a.Id, ct));
            Assert.True((await db.PhotoDeletes.SingleAsync(p => p.OwnerId == a.Id, ct)).DueAt > DateTimeOffset.UtcNow);
            objects.FailAfterPut = false;
            await DrainAsync();
            Assert.Empty(objects.Files);

            // Same operation, two concurrent retries. Both see one committed photo.
            var replies = await Task.WhenAll(SavePhotoAsync(a, upload, ct), SavePhotoAsync(a, upload, ct));
            var photo = Assert.Single(replies[0].Photos);
            Assert.Equal(photo, Assert.Single(replies[1].Photos));
            Assert.Single(objects.Files);
            var row = await db.Photos.AsNoTracking().SingleAsync(p => p.OwnerId == a.Id, ct);
            db.PhotoDeletes.Add(PhotoCleanup.Pending(row, DateTimeOffset.UtcNow));
            await db.SaveChangesAsync(ct);
            await DrainAsync();
            Assert.Single(objects.Files);
            objects.Enabled = false;
            using var unavailable = await PhotoRequestAsync(a, photo.Id, ct);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
            objects.Enabled = true;
            objects.FailDelete = true;
            var remove = new PhotoChange(Guid.NewGuid(), 1, "delete", photo.Id, null);
            var result = await SavePhotoAsync(a, remove, ct);
            Assert.Empty(result.Photos);
            Assert.Single(objects.Files);
            Assert.False(await db.Photos.AnyAsync(p => p.OwnerId == a.Id, ct));
            using var revoked = await PhotoRequestAsync(a, photo.Id, ct);
            Assert.Equal(HttpStatusCode.NotFound, revoked.StatusCode);
            objects.FailDelete = false;
            await DrainAsync();
            Assert.Empty(objects.Files);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES and configure the isolated loopback enix-fit-test bucket.",
        SkipUnless = nameof(HasPhotoStorage))]
    [Trait("Category", "PostgreSQL")]
    public Task B01_PrivateS3PersistsOnlyProtectedPngAndRemovesItOnDelete() =>
        WithPhotoOwnersAsync(null, async (a, b, services, ct) =>
        {
            var db = services.GetRequiredService<BodyStore>();
            var objects = Assert.IsType<PhotoS3>(services.GetRequiredService<IPhotoObjects>());
            Assert.True(objects.Enabled);
            var upload = PhotoTests.Squares();
            var saved = await SavePhotoAsync(a, upload, ct);
            Assert.True(saved.PhotosEnabled);
            Assert.Equal(1, saved.Revision);
            var photo = Assert.Single(saved.Photos);
            Assert.Equal((upload.Width, upload.Height, upload.Date), (photo.Width, photo.Height, photo.Date));
            var row = await db.Photos.AsNoTracking().SingleAsync(p => p.OwnerId == a.Id, ct);
            Assert.DoesNotContain(a.Id.ToString("N"), row.ObjectKey);
            Assert.DoesNotContain(photo.Id.ToString("N"), row.ObjectKey);
            var ciphertext = await objects.GetAsync(row.ObjectKey, ct);
            Assert.False(ciphertext.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71 }));
            Assert.True(ciphertext.AsSpan().IndexOf(upload.Rgb) < 0);
            Assert.False(await db.PhotoDeletes.AnyAsync(p => p.OwnerId == a.Id, ct));

            var repeat = await SavePhotoAsync(a, upload, ct);
            Assert.Equal(photo, Assert.Single(repeat.Photos));
            Assert.Equal(1, repeat.Revision);
            using var reuse = await PhotoRequestAsync(a, upload with { Rgb = new byte[12] }, ct);
            Assert.Equal(HttpStatusCode.Conflict, reuse.StatusCode);
            using var stale = await PhotoRequestAsync(a, upload with { OperationId = Guid.NewGuid() }, ct);
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            using var read = await PhotoRequestAsync(a, photo.Id, ct);
            Assert.Equal(HttpStatusCode.OK, read.StatusCode);
            Assert.Equal("image/png", read.Content.Headers.ContentType?.MediaType);
            Assert.Equal("nosniff", Assert.Single(read.Headers.GetValues("X-Content-Type-Options")));
            PhotoTests.VerifyPng(upload, await read.Content.ReadAsByteArrayAsync(ct));
            using var actor = await PhotoRequestAsync(a, photo.Id, ct, expected: b.Id);
            Assert.Equal(HttpStatusCode.Forbidden, actor.StatusCode);
            using var noActor = await a.Client.GetAsync(PhotoBase + "/" + photo.Id, ct);
            Assert.Equal(HttpStatusCode.BadRequest, noActor.StatusCode);
            var edit = new PhotoChange(Guid.NewGuid(), 1, "editDate", photo.Id, new(2026, 3, 5));
            var remove = new PhotoChange(Guid.NewGuid(), 2, "delete", photo.Id, null);
            foreach (var command in new object[] { photo.Id, Guid.NewGuid(), edit with { BaseRevision = 0 },
                remove with { BaseRevision = 0 } })
            {
                using var denied = await PhotoRequestAsync(b, command, ct);
                Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
            }
            using var csrf = await PhotoRequestAsync(a, edit, ct, csrf: false);
            Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
            var edited = await SavePhotoAsync(a, edit, ct);
            Assert.Equal(2, edited.Revision);
            Assert.Equal(photo with { Date = edit.Date!.Value }, Assert.Single(edited.Photos));
            Assert.Equal(ciphertext, await objects.GetAsync(row.ObjectKey, ct));
            var gone = await SavePhotoAsync(a, remove, ct);
            Assert.Empty(gone.Photos);
            Assert.Equal(3, gone.Revision);
            Assert.Equal(3, (await SavePhotoAsync(a, remove, ct)).Revision);
            Assert.Empty((await SavePhotoAsync(a, upload, ct)).Photos);
            using var revoked = await PhotoRequestAsync(a, photo.Id, ct);
            Assert.Equal(HttpStatusCode.NotFound, revoked.StatusCode);
            var absent = await Assert.ThrowsAnyAsync<AmazonS3Exception>(() => objects.GetAsync(row.ObjectKey, ct));
            Assert.Equal(HttpStatusCode.NotFound, absent.StatusCode);
            Assert.False(await db.PhotoDeletes.AnyAsync(p => p.OwnerId == a.Id, ct));
        });
}
