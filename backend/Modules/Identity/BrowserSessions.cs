using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Identity;

internal sealed class BrowserSessions(IdentityStore db, TimeProvider clock)
{
    private const string Scheme = CookieAuthenticationDefaults.AuthenticationScheme;
    private const string Stamp = "enix:security-stamp";
    internal const string SessionId = "enix:session";

    public static Guid? UserId(ClaimsPrincipal principal) =>
        Guid.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    public async Task ValidateAsync(CookieValidatePrincipalContext context)
    {
        var http = context.HttpContext;
        // Health probes must remain independent of private session storage.
        if (http.Request.Path.StartsWithSegments("/api/health"))
        {
            context.RejectPrincipal();
            return;
        }

        if (!await CurrentAsync(http, context.Principal!))
            context.RejectPrincipal();
    }

    internal async Task<bool> CurrentAsync(HttpContext http, ClaimsPrincipal? validated = null)
    {
        var now = clock.GetUtcNow();
        var principal = validated ?? http.User;
        var stamp = principal.FindFirstValue(Stamp);
        return UserId(principal) is Guid userId &&
            Guid.TryParse(principal.FindFirstValue(SessionId), out var sessionId) &&
            stamp is not null &&
            await db.Sessions.AnyAsync(session =>
                session.Id == sessionId && session.UserId == userId && session.ExpiresAt > now &&
                db.Users.Any(user => user.Id == userId && user.DeleteAt == null && user.SecurityStamp == stamp),
                http.RequestAborted);
    }

    public async Task OpenAsync(HttpContext http, ApplicationUser user)
    {
        var now = clock.GetUtcNow();
        await db.Sessions.Where(row => row.UserId == user.Id && row.ExpiresAt <= now)
            .ExecuteDeleteAsync(http.RequestAborted);
        var session = new UserSession
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            SignedInAt = now,
            ExpiresAt = now.AddDays(14)
        };
        db.Sessions.Add(session);
        await db.SaveChangesAsync(http.RequestAborted);
        var identity = new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(SessionId, session.Id.ToString()),
            new Claim(Stamp, user.SecurityStamp!)
        ], Scheme);
        await http.SignInAsync(Scheme, new ClaimsPrincipal(identity),
            new AuthenticationProperties { IsPersistent = true });
    }

    public async Task<OfflineAccess?> OfflineAccessAsync(HttpContext http)
    {
        var id = Guid.Parse(http.User.FindFirstValue(SessionId)!);
        var userId = UserId(http.User);
        var session = await db.Sessions.AsNoTracking().SingleOrDefaultAsync(
            row => row.Id == id && row.UserId == userId, http.RequestAborted);
        var now = clock.GetUtcNow();
        if (session == null || session.ExpiresAt <= now || session.SignedInAt > now) return null;

        var deadline = session.SignedInAt.AddHours(24);
        return new(session.UserId, session.SignedInAt,
            deadline < session.ExpiresAt ? deadline : session.ExpiresAt, now);
    }

    public async Task CloseAsync(HttpContext http)
    {
        var id = Guid.Parse(http.User.FindFirstValue(SessionId)!);
        var userId = UserId(http.User);
        await db.Sessions.Where(row => row.Id == id && row.UserId == userId)
            .ExecuteDeleteAsync(http.RequestAborted);
        await SignOutAsync(http);
    }

    internal Task SignOutAsync(HttpContext http) => http.SignOutAsync(Scheme);
}
