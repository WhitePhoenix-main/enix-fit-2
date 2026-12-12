using EnixFit.Billing;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace EnixFit.Identity;

public static class IdentityEndpoints
{
    public static void MapIdentityModule(this IEndpointRouteBuilder endpoints)
    {
        var account = endpoints.MapGroup("/api/v1").WithTags("Identity").RequireAuthorization().RequireRateLimiting("account")
            .ProducesProblem(429);
        account.MapGet("/auth/csrf", (IAntiforgery antiforgery, HttpContext http) =>
            TypedResults.Ok(new CsrfToken(antiforgery.GetAndStoreTokens(http).RequestToken!,
                BrowserSessions.UserId(http.User))))
            .AllowAnonymous().WithName("GetCsrfToken");

        var credentials = account.MapGroup("/auth").AllowAnonymous()
            .RequireRateLimiting("credentials")
            .ProducesProblem(400).ProducesProblem(403).ProducesProblem(409);
        credentials.MapPost("/register", RegisterAsync).WithName("Register").Produces<Profile>();
        credentials.MapPost("/login", LoginAsync).WithName("Login").Produces<Profile>().ProducesProblem(401);
        account.MapPost("/auth/logout", LogoutAsync).WithName("Logout")
            .Produces(204).ProducesProblem(401).ProducesProblem(403);
        account.MapGet("/profile", GetProfileAsync).WithName("GetProfile")
            .Produces<Profile>().ProducesProblem(401);
        account.MapGet("/offline/access", async (BrowserSessions sessions, HttpContext http) =>
            await sessions.OfflineAccessAsync(http) is { } access ? Results.Ok(access) : Results.Unauthorized())
            .WithName("GetOfflineAccess").Produces<OfflineAccess>().ProducesProblem(401);
        account.MapPut("/profile", UpdateProfileAsync).WithName("UpdateProfile")
            .Produces<Profile>().ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(409);
    }

    private static async Task<IResult> RegisterAsync(Credentials input, HttpContext http,
        UserManager<ApplicationUser> users, BrowserSessions sessions, IEntitlements access,
        CredentialThrottle throttle, ILogger<ApplicationUser> audit)
    {
        if (http.User.Identity?.IsAuthenticated == true) return Results.Conflict();
        if (!input.IsValid(registering: true)) return Results.BadRequest();
        if (!throttle.TryAcquire(users.NormalizeEmail(input.Email)!)) return Results.StatusCode(429);

        var user = new ApplicationUser
        {
            UserName = Guid.NewGuid().ToString("N"),
            Email = input.Email,
            Profile = new UserProfile()
        };
        try
        {
            var result = await users.CreateAsync(user, input.Password);
            if (!result.Succeeded)
            {
                audit.LogInformation("Registration rejected");
                return Results.BadRequest();
            }
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "EmailIndex" })
        {
            // Concurrent registration of an identical normalized address.
            audit.LogInformation("Registration rejected");
            return Results.BadRequest();
        }

        await sessions.OpenAsync(http, user);
        audit.LogInformation("Registration succeeded");
        return await ProfileAsync(user, access, http.RequestAborted);
    }

    private static async Task<IResult> LoginAsync(Credentials input, HttpContext http,
        UserManager<ApplicationUser> users, IdentityStore db, BrowserSessions sessions, IEntitlements access,
        CredentialThrottle throttle, ILogger<ApplicationUser> audit)
    {
        if (http.User.Identity?.IsAuthenticated == true) return Results.Conflict();
        if (!input.IsValid(registering: false)) return Results.BadRequest();
        if (!throttle.TryAcquire(users.NormalizeEmail(input.Email)!)) return Results.StatusCode(429);

        await using var tx = await db.Database.BeginTransactionAsync(http.RequestAborted);
        var user = await AccountService.VerifyAsync(input, users, db, http.RequestAborted);
        if (user is null)
        {
            audit.LogInformation("Sign-in rejected");
            return Results.Unauthorized();
        }
        if (user.DeleteAt is { } deadline)
            return Results.Problem(statusCode: 409, extensions: new Dictionary<string, object?>
            {
                ["code"] = "deletion_pending",
                ["deleteAt"] = deadline,
                ["traceId"] = http.TraceIdentifier
            });

        await db.Entry(user).Reference(row => row.Profile).LoadAsync(http.RequestAborted);
        await sessions.OpenAsync(http, user);
        await tx.CommitAsync(http.RequestAborted);
        audit.LogInformation("Sign-in succeeded");
        return await ProfileAsync(user, access, http.RequestAborted);
    }

    private static async Task<IResult> LogoutAsync(HttpContext http, BrowserSessions sessions,
        ILogger<ApplicationUser> audit)
    {
        await sessions.CloseAsync(http);
        audit.LogInformation("Sign-out succeeded");
        return Results.NoContent();
    }

    private static Task<ApplicationUser?> CurrentUserAsync(HttpContext http, IdentityStore db)
    {
        var id = BrowserSessions.UserId(http.User);
        return db.Users.Include(user => user.Profile).SingleOrDefaultAsync(user => user.Id == id, http.RequestAborted);
    }

    private static async Task<IResult> ProfileAsync(ApplicationUser user, IEntitlements access, CancellationToken token) =>
        Results.Ok(Profile.From(user) with { Entitlements = await access.GetAsync(user.Id, token) });

    private static async Task<IResult> GetProfileAsync(HttpContext http, IdentityStore db, IEntitlements access)
    {
        var user = await CurrentUserAsync(http, db);
        return user is null ? Results.Unauthorized() : await ProfileAsync(user, access, http.RequestAborted);
    }

    private static async Task<IResult> UpdateProfileAsync(UpdateProfile input, HttpContext http, IdentityStore db,
        IEntitlements access)
    {
        if (!input.IsValid()) return Results.BadRequest();
        var user = await CurrentUserAsync(http, db);
        if (user is null) return Results.Unauthorized();

        var profile = user.Profile!;
        profile.DisplayName = input.DisplayName.Trim();
        profile.Locale = input.Locale;
        profile.Theme = input.Theme;
        profile.Unit = input.Unit;
        profile.TimeZone = input.TimeZone;
        profile.Onboarded = true;
        profile.Revision++;
        try
        {
            await db.SaveChangesAsync(http.RequestAborted);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Results.Conflict();
        }
        return await ProfileAsync(user, access, http.RequestAborted);
    }
}
