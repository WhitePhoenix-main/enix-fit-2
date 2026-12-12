using System.Data;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Body;

internal sealed class BodyService(BodyStore db, IPhotoAvailability photos)
{
    public static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    public static IResult Problem(HttpContext http, int status, string code) =>
        Results.Problem(statusCode: status, extensions: new Dictionary<string, object?>
        {
            ["code"] = code,
            ["traceId"] = http.TraceIdentifier
        });

    public async Task<BodyBook> ReadAsync(Guid owner, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var revision = await db.States.AsNoTracking().Where(row => row.OwnerId == owner)
            .Select(row => row.Revision).SingleOrDefaultAsync(token);
        var book = await BookAsync(owner, revision, token);
        await tx.CommitAsync(token);
        return book;
    }

    private async Task<BodyBook> BookAsync(Guid owner, int revision, CancellationToken token)
    {
        var metrics = await db.Metrics.AsNoTracking().Where(row => row.OwnerId == owner && row.Name != null)
            .OrderBy(row => row.NormalizedName).ThenBy(row => row.Key)
            .Select(row => new BodyMetric(row.Key, row.Name!)).ToArrayAsync(token);
        var entries = await db.Entries.AsNoTracking().Where(row => row.OwnerId == owner)
            .OrderByDescending(row => row.Date).ThenBy(row => row.Metric)
            .Select(row => new BodyEntry(row.Id, row.Metric, row.Date, row.Value, row.Unit)).ToArrayAsync(token);
        var goals = await db.Goals.AsNoTracking().Where(row => row.OwnerId == owner).OrderBy(row => row.Metric)
            .Select(row => new BodyGoal(row.Metric, row.Value, row.Unit)).ToArrayAsync(token);
        var images = await db.Photos.AsNoTracking().Where(row => row.OwnerId == owner)
            .OrderByDescending(row => row.Date).ThenBy(row => row.Id)
            .Select(row => new BodyPhoto(row.Id, row.Date, row.Width, row.Height)).ToArrayAsync(token);
        return new BodyBook(owner, revision, metrics, entries, goals, images, photos.Enabled);
    }

    public async Task<IResult> ApplyAsync(HttpContext http, Guid expectedActor, Guid operationId, int baseRevision,
        object command, Func<Guid, BodyStore, CancellationToken, Task> mutate, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (operationId == Guid.Empty || baseRevision < 0) return Results.BadRequest();
        var hash = Fingerprint(command);
        try
        {
            // The book spans measurements, goals and images. Serialize only this owner's writers.
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, token);
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO body."States" ("OwnerId", "Revision") VALUES ({owner}, 0)
                ON CONFLICT ("OwnerId") DO NOTHING
                """, token);
            await db.Database.ExecuteSqlAsync($"""
                SELECT "OwnerId" FROM body."States" WHERE "OwnerId" = {owner} FOR UPDATE
                """, token);
            var state = await db.States.SingleAsync(row => row.OwnerId == owner, token);
            var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(row =>
                row.OwnerId == owner && row.OperationId == operationId, token);
            if (receipt != null)
            {
                if (!CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, hash))
                    throw new BodyFault(409, "operation_reused");
            }
            else
            {
                if (state.Revision != baseRevision) throw new BodyFault(409, "stale_revision");
                if (state.Revision == 0)
                {
                    db.Metrics.AddRange(new BodyMetricRow { OwnerId = owner, Key = "weight" },
                        new BodyMetricRow { OwnerId = owner, Key = "fat" });
                    await db.SaveChangesAsync(token);
                }
                await mutate(owner, db, token);
                state.Revision++;
                receipt = new BodyReceipt
                {
                    OwnerId = owner,
                    OperationId = operationId,
                    Revision = state.Revision,
                    Fingerprint = hash
                };
                db.Operations.Add(receipt);
                await db.SaveChangesAsync(token);
            }
            var book = await BookAsync(owner, state.Revision, token);
            await tx.CommitAsync(token);
            http.Response.Headers["X-Operation-Id"] = operationId.ToString();
            http.Response.Headers["X-Applied-Revision"] = receipt.Revision.ToString(CultureInfo.InvariantCulture);
            return Results.Ok(book);
        }
        catch (BodyFault fault)
        {
            return Problem(http, fault.Status, fault.Code);
        }
    }

    private static byte[] Fingerprint(object command)
    {
        // Separate the three command domains. Hash the raw pixels once rather than
        // allocating a second multi-megabyte JSON payload for every upload.
        object content = command switch
        {
            BodyCommand body => new
            {
                kind = "measurement",
                body.OperationId,
                body.BaseRevision,
                body.Action,
                body.Id,
                body.Name,
                body.Metric,
                body.Date,
                value = body.Value?.ToString("G29", CultureInfo.InvariantCulture),
                body.Unit
            },
            PhotoUpload upload => new
            {
                kind = "upload",
                upload.OperationId,
                upload.BaseRevision,
                upload.Date,
                upload.Width,
                upload.Height,
                pixels = SHA256.HashData(upload.Rgb)
            },
            PhotoChange change => new { kind = "photo", change },
            _ => throw new ArgumentException("Unsupported body command.")
        };
        return SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(content));
    }
}
