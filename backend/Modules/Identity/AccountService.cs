using System.Data;
using System.Data.Common;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging;

namespace EnixFit.Identity;

// The host joins domain-owned adapters to Identity's transaction. No EF entities cross this boundary.
public interface IAccountData
{
    Task SetSuspensionAsync(DbTransaction tx, Guid owner, bool suspended, CancellationToken token);
    Task QueuePhotosAsync(DbTransaction tx, Guid owner, CancellationToken token);
    Task<Stream> ExportAsync(DbTransaction tx, Profile profile, DateTimeOffset now, CancellationToken token);
}

public sealed class MediaUnavailableException : Exception;

internal sealed class ExportGate : IDisposable
{
    private readonly SemaphoreSlim capacity = new(1, 1);

    internal bool TryEnter(HttpResponse response)
    {
        if (!capacity.Wait(0)) return false;
        response.OnCompleted(() =>
        {
            capacity.Release();
            return Task.CompletedTask;
        });
        return true;
    }

    public void Dispose() => capacity.Dispose();
}

internal sealed class AccountService(IdentityStore db, UserManager<ApplicationUser> users, BrowserSessions sessions,
    CredentialThrottle throttle, TimeProvider clock, IAccountData data, ExportGate gate, ILogger<AccountService> audit)
    : IAccountService
{
    internal static async Task<ApplicationUser?> VerifyAsync(Credentials input, UserManager<ApplicationUser> users,
        IdentityStore db, CancellationToken token)
    {
        var normalized = users.NormalizeEmail(input.Email);
        // Share the account lock with deletion, login and cancellation. FOR NO KEY UPDATE
        // does not prevent independent module writes from checking an owner FK.
        var user = await db.Users.FromSql($"""
            SELECT * FROM identity."AspNetUsers" WHERE "NormalizedEmail" = {normalized} FOR NO KEY UPDATE
            """).SingleOrDefaultAsync(token);
        if (user == null)
        {
            _ = users.PasswordHasher.HashPassword(new ApplicationUser(), input.Password);
            return null;
        }
        return await users.CheckPasswordAsync(user, input.Password) && !await users.IsLockedOutAsync(user)
            ? user : null;
    }

    private async Task<(ApplicationUser? User, IResult? Error)> ReauthenticateAsync(
        HttpContext http, Guid expectedActor, string? password, bool write)
    {
        if (BrowserSessions.UserId(http.User) != expectedActor) return (null, Results.StatusCode(403));
        if (password is not { Length: > 0 and <= 128 }) return (null, Results.BadRequest());
        var token = http.RequestAborted;
        var query = write
            ? db.Users.FromSql($"""SELECT * FROM identity."AspNetUsers" WHERE "Id" = {expectedActor} FOR NO KEY UPDATE""")
            : db.Users.Where(row => row.Id == expectedActor);
        var user = await query.SingleOrDefaultAsync(token);
        if (user == null || user.DeleteAt != null || !await sessions.CurrentAsync(http))
            return (null, Results.Unauthorized());
        if (!throttle.TryAcquire(user.NormalizedEmail!)) return (null, Results.StatusCode(429));
        if (user.PasswordHash == null || await users.IsLockedOutAsync(user) ||
            users.PasswordHasher.VerifyHashedPassword(user, user.PasswordHash, password) == PasswordVerificationResult.Failed)
        {
            audit.LogInformation("Account reauthentication rejected");
            return (null, Results.BadRequest());
        }
        return (user, null);
    }

    public async Task<IResult> DeleteAsync(HttpContext http, Guid expectedActor, DeletionRequest input)
    {
        if (!input.Confirm) return Results.BadRequest();
        var token = http.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var (user, error) = await ReauthenticateAsync(http, expectedActor, input.Password, true);
        if (error != null) return error;
        await data.SetSuspensionAsync(tx.GetDbTransaction(), expectedActor, true, token);
        var deleteAt = clock.GetUtcNow().AddDays(7);
        deleteAt = deleteAt.AddTicks(-(deleteAt.Ticks % 10)); // PostgreSQL timestamp precision
        user!.DeleteAt = deleteAt;
        await ResetSessionsAsync(user, token);
        await tx.CommitAsync(token);
        await sessions.SignOutAsync(http);
        audit.LogInformation("Account deletion scheduled, sessions revoked");
        return Results.Ok(new DeletionStatus(deleteAt));
    }

    public async Task<IResult> CancelAsync(HttpContext http, Credentials input)
    {
        if (http.User.Identity?.IsAuthenticated == true) return Results.Conflict();
        if (!input.IsValid(registering: false)) return Results.BadRequest();
        if (!throttle.TryAcquire(users.NormalizeEmail(input.Email)!)) return Results.StatusCode(429);
        var token = http.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var user = await VerifyAsync(input, users, db, token);
        if (user?.DeleteAt is not { } due || clock.GetUtcNow() >= due) return Results.Unauthorized();
        await data.SetSuspensionAsync(tx.GetDbTransaction(), user.Id, false, token);
        if (clock.GetUtcNow() >= due) return Results.Unauthorized();
        user.DeleteAt = null;
        await ResetSessionsAsync(user, token);
        await tx.CommitAsync(token);
        audit.LogInformation("Account deletion cancelled, sign-in required");
        return Results.NoContent();
    }

    private async Task ResetSessionsAsync(ApplicationUser user, CancellationToken token)
    {
        user.SecurityStamp = Guid.NewGuid().ToString("N");
        user.ConcurrencyStamp = Guid.NewGuid().ToString("N");
        await db.Sessions.Where(s => s.UserId == user.Id).ExecuteDeleteAsync(token);
        await db.SaveChangesAsync(token);
    }

    public async Task<IResult> ExportAsync(HttpContext http, Guid expectedActor, ExportRequest input)
    {
        var token = http.RequestAborted;
        Stream? archive = null;
        try
        {
            await using (var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token))
            {
                var (user, error) = await ReauthenticateAsync(http, expectedActor, input.Password, false);
                if (error != null) return error;
                if (!gate.TryEnter(http.Response)) return Results.StatusCode(429);
                await db.Entry(user!).Reference(row => row.Profile).LoadAsync(token);
                archive = await data.ExportAsync(tx.GetDbTransaction(), Profile.From(user!), clock.GetUtcNow(), token);
                await tx.CommitAsync(token);
            }
            // Media reads can take time. Revalidate outside the export snapshot before serving any bytes.
            if (!await sessions.CurrentAsync(http)) return Results.Unauthorized();
            http.Response.Headers.XContentTypeOptions = "nosniff";
            http.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            var result = Results.Stream(archive, "application/zip", "enix-fit.zip", enableRangeProcessing: false);
            archive = null;
            audit.LogInformation("Account archive prepared");
            return result;
        }
        catch (InvalidDataException)
        {
            return Results.StatusCode(413);
        }
        catch (MediaUnavailableException)
        {
            return Results.Problem(statusCode: 503,
                extensions: new Dictionary<string, object?> { ["code"] = "media_unavailable", ["traceId"] = http.TraceIdentifier });
        }
        finally
        {
            if (archive != null) await archive.DisposeAsync();
        }
    }
}
