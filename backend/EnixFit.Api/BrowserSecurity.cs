using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.RateLimiting;

namespace EnixFit.Api;

internal static class BrowserSecurity
{
    internal const string Header = "X-CSRF-TOKEN";

    public static void AddBrowserSecurity(this WebApplicationBuilder builder)
    {
        builder.Services.AddAntiforgery(options =>
        {
            options.HeaderName = Header;
            options.SuppressReadingTokenFromFormBody = true;
            options.Cookie.Name = "__Host-enix-csrf";
            options.Cookie.Path = "/";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            // In development Next rewrites to HTTP on loopback. Cookie policy below
            // still enforces Secure on every Set-Cookie sent to the browser.
            options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
                ? CookieSecurePolicy.SameAsRequest
                : CookieSecurePolicy.Always;
        });
        builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("credentials", context => PerAddress(context, 30));
            options.AddPolicy("account", context => PerAddress(context, 240));
            options.AddPolicy("library", context => PerAddress(context, 240));
            options.AddPolicy("training", context => PerAddress(context, 240));
            options.AddPolicy("programs", context => PerAddress(context, 240));
            options.AddPolicy("engine", context => PerAddress(context, 240));
            options.AddPolicy("analytics", context => PerAddress(context, 240));
            options.AddPolicy("body", context => PerAddress(context, 240));
            options.AddPolicy("body-photo-upload", context => PerAddress(context, 20));
            options.AddPolicy("social", context => PerAddress(context, 240));
            options.AddPolicy("social-write", context => PerAddress(context, 60));
            options.AddPolicy("coaching", context => PerAddress(context, 240));
            options.AddPolicy("coaching-write", context => PerAddress(context, 60));
            options.AddPolicy("readiness", context => PerAddress(context, 120));
        });
    }

    private static RateLimitPartition<string> PerAddress(HttpContext context, int limit) =>
        RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) });

    public static void UseBrowserSecurity(this WebApplication app)
    {
        var development = app.Environment.IsDevelopment();
        var browserOrigin = app.Configuration["Security:BrowserOrigin"];
        app.UseExceptionHandler(branch => branch.Run(http => ProblemAsync(http, 500)));
        app.UseStatusCodePages(context => ProblemAsync(context.HttpContext, context.HttpContext.Response.StatusCode));
        app.UseCookiePolicy(new CookiePolicyOptions { Secure = CookieSecurePolicy.Always });
        app.UseRouting();
        app.Use(async (http, next) =>
        {
            if (http.Request.Path.StartsWithSegments("/api/v1"))
            {
                http.Response.Headers.CacheControl = "no-store";
                if (!http.Request.IsHttps && !(development &&
                    http.Connection.RemoteIpAddress is { } address && IPAddress.IsLoopback(address)))
                {
                    http.Response.StatusCode = 403;
                    return;
                }
                var limit = 16_384;
                if (HttpMethods.IsPost(http.Request.Method))
                {
                    var path = http.Request.Path.Value?.TrimEnd('/');
                    if (string.Equals(path, "/api/v1/training/operations", StringComparison.OrdinalIgnoreCase))
                        limit = 512 * 1024;
                    if (string.Equals(path, "/api/v1/programs/operations", StringComparison.OrdinalIgnoreCase))
                        limit = 1024 * 1024;
                    if (string.Equals(path, "/api/v1/engine/preview", StringComparison.OrdinalIgnoreCase))
                        limit = 64 * 1024;
                    if (string.Equals(path, "/api/v1/body/photos/upload", StringComparison.OrdinalIgnoreCase))
                        limit = 7 * 1024 * 1024;
                    if (string.Equals(path, "/api/v1/training/import/preview", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(path, "/api/v1/training/import/commit", StringComparison.OrdinalIgnoreCase))
                        limit = 7 * 1024 * 1024;
                }
                if (http.Request.ContentLength > limit)
                {
                    http.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                    return;
                }
                if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
                    size.MaxRequestBodySize = limit;
            }
            await next();
        });
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();
        app.Use(async (http, next) =>
        {
            if (http.Request.Method is not ("GET" or "HEAD" or "OPTIONS"))
            {
                var origin = http.Request.Headers.Origin.ToString();
                var allowed = (development && origin is "http://127.0.0.1:3000" or "http://localhost:3000") ||
                    (origin.StartsWith("https://", StringComparison.Ordinal) && origin == browserOrigin);
                if (!allowed || http.Request.Headers[Header].Count != 1 ||
                    !await http.RequestServices.GetRequiredService<IAntiforgery>().IsRequestValidAsync(http))
                {
                    http.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return;
                }
            }
            await next();
        });
    }

    private static Task ProblemAsync(HttpContext http, int status)
    {
        http.Response.Headers.CacheControl = "no-store";
        var code = status switch
        {
            400 => "invalid_request",
            401 => "unauthorized",
            403 => "forbidden",
            404 => "not_found",
            409 => "conflict",
            413 => "payload_too_large",
            415 => "unsupported_media_type",
            429 => "too_many_requests",
            _ => "request_failed"
        };
        return Results.Problem(statusCode: status,
            extensions: new Dictionary<string, object?> { ["code"] = code, ["traceId"] = http.TraceIdentifier })
            .ExecuteAsync(http);
    }
}
