using System.Buffers;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EnixFit.Body;

public static class PhotoModule
{
    private static readonly JsonSerializerOptions Input = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false
    };

    public static void AddPhotoModule(this IServiceCollection services)
    {
        services.AddSingleton<IPhotoObjects, PhotoS3>();
        services.AddSingleton<PhotoStorage>();
        services.AddSingleton<IPhotoAvailability>(provider => provider.GetRequiredService<PhotoStorage>());
        services.AddSingleton<PhotoCleanup>();
        services.AddHostedService(provider => provider.GetRequiredService<PhotoCleanup>());
        services.AddSingleton<PhotoLimits>();
    }

    public static void MapPhotoEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/body/photos").WithTags("Body").RequireAuthorization()
            .ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404)
            .ProducesProblem(429).ProducesProblem(503);
        group.MapGet("/{id:guid}", ReadAsync).WithName("ReadBodyPhoto").RequireRateLimiting("body")
            .Produces(200, typeof(Stream), "image/png");
        group.MapPost("/upload", UploadAsync).WithName("UploadBodyPhoto").RequireRateLimiting("body-photo-upload")
            .Accepts<PhotoUpload>("application/json").Produces<BodyBook>()
            .ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
        group.MapPost("/operations", ChangeAsync).WithName("ChangeBodyPhoto").RequireRateLimiting("body")
            .Accepts<PhotoChange>("application/json").Produces<BodyBook>()
            .ProducesProblem(409).ProducesProblem(413).ProducesProblem(415);
    }

    private static async Task<IResult> ReadAsync(Guid id, [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] BodyStore db, [FromServices] PhotoStorage storage,
        [FromServices] PhotoLimits limits, CancellationToken token)
    {
        var owner = BodyService.OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!limits.TryRead(http.Response)) return Results.StatusCode(429);
        var row = await db.Photos.AsNoTracking().SingleOrDefaultAsync(p => p.OwnerId == owner && p.Id == id, token);
        if (row == null) return BodyService.Problem(http, 404, "not_found");
        try
        {
            var bytes = await storage.ReadAsync(row, token);
            // A deletion may have committed while storage was being read.
            if (!await db.Photos.AnyAsync(p => p.OwnerId == owner && p.Id == id && p.ObjectKey == row.ObjectKey, token))
                return BodyService.Problem(http, 404, "not_found");
            http.Response.Headers.XContentTypeOptions = "nosniff";
            http.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            return Results.Bytes(bytes, "image/png", enableRangeProcessing: false);
        }
        catch (BodyFault fault)
        {
            return BodyService.Problem(http, fault.Status, fault.Code);
        }
    }

    private static async Task<IResult> UploadAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] BodyService service, [FromServices] PhotoCleanup cleanup,
        [FromServices] PhotoLimits limits, CancellationToken token)
    {
        if (BodyService.OwnerId(http) != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        if (!limits.TryUpload(http.Response)) return Results.StatusCode(429);
        PhotoUpload? upload;
        try
        {
            upload = await ReadInputAsync<PhotoUpload>(http.Request, 7 * 1024 * 1024, token);
        }
        catch (BadHttpRequestException invalid)
        {
            return Results.StatusCode(invalid.StatusCode);
        }
        if (upload == null || !upload.IsValid()) return Results.BadRequest();
        try
        {
            return await service.ApplyAsync(http, expectedActor, upload.OperationId, upload.BaseRevision, upload,
                (owner, db, ct) => cleanup.StoreAsync(db, new BodyPhotoRow
                {
                    OwnerId = owner,
                    Id = Guid.NewGuid(),
                    ObjectKey = PhotoStorage.NewKey(),
                    Date = upload.Date,
                    Width = upload.Width,
                    Height = upload.Height
                }, upload, ct), token);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(upload.Rgb);
        }
    }

    private static async Task<IResult> ChangeAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, [FromServices] BodyService service, [FromServices] PhotoCleanup cleanup, CancellationToken token)
    {
        if (BodyService.OwnerId(http) != expectedActor) return Results.StatusCode(403);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        PhotoChange? change;
        try
        {
            change = await ReadInputAsync<PhotoChange>(http.Request, 16 * 1024, token);
        }
        catch (BadHttpRequestException invalid)
        {
            return Results.StatusCode(invalid.StatusCode);
        }
        if (change == null || !change.IsValid()) return Results.BadRequest();
        BodyPhotoDeleteRow? pending = null;
        var result = await service.ApplyAsync(http, expectedActor, change.OperationId, change.BaseRevision, change,
            async (owner, db, ct) =>
            {
                var row = await db.Photos.SingleOrDefaultAsync(p => p.OwnerId == owner && p.Id == change.Id, ct)
                    ?? throw new BodyFault(404, "not_found");
                if (change.Date is { } date)
                {
                    row.Date = date;
                    return;
                }
                pending = PhotoCleanup.Pending(row, DateTimeOffset.UtcNow);
                db.PhotoDeletes.Add(pending);
                db.Photos.Remove(row);
            }, token);
        if (pending != null) await cleanup.TryRemoveAsync(pending, token);
        return result;
    }

    private static async Task<T?> ReadInputAsync<T>(HttpRequest request, int limit, CancellationToken token)
        where T : class
    {
        // Bound chunked requests even on hosts without IHttpMaxRequestBodySizeFeature.
        if (request.ContentLength > limit) throw new BadHttpRequestException("Request too large.", 413);
        int size = (int)(request.ContentLength ?? limit) + 1;
        var buffer = ArrayPool<byte>.Shared.Rent(size);
        try
        {
            int count = await request.Body.ReadAtLeastAsync(buffer.AsMemory(0, size), size,
                throwOnEndOfStream: false, token);
            if (count == size) throw new BadHttpRequestException("Request too large.", 413);
            return JsonSerializer.Deserialize<T>(buffer.AsSpan(0, count), Input);
        }
        catch (JsonException)
        {
            return null;
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer, clearArray: true);
        }
    }
}

internal sealed class PhotoLimits : IDisposable
{
    private readonly SemaphoreSlim uploads = new(2, 2);
    private readonly SemaphoreSlim reads = new(4, 4);

    public bool TryUpload(HttpResponse response) => Acquire(uploads, response);
    public bool TryRead(HttpResponse response) => Acquire(reads, response);

    private static bool Acquire(SemaphoreSlim semaphore, HttpResponse response)
    {
        if (!semaphore.Wait(0)) return false;
        response.OnCompleted(() =>
        {
            semaphore.Release();
            return Task.CompletedTask;
        });
        return true;
    }

    public void Dispose()
    {
        uploads.Dispose();
        reads.Dispose();
    }
}
