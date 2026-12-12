using System.Net.Mail;
using System.Text.Json.Serialization;
using EnixFit.Billing;

namespace EnixFit.Identity;

public sealed record CsrfToken(string Token, Guid? Id);
public sealed record OfflineAccess(Guid UserId, DateTimeOffset SignedInAt,
    DateTimeOffset ValidUntil, DateTimeOffset ServerTime);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class Credentials
{
    public required string Email { get; init; }
    public required string Password { get; init; }

    internal bool IsValid(bool registering) =>
        Email is { Length: > 0 and <= 254 } && Email.All(c => !char.IsControl(c) && !char.IsWhiteSpace(c)) &&
        MailAddress.TryCreate(Email, out var address) && address.Address == Email &&
        Password is { Length: > 0 and <= 128 } && (!registering ||
            (Password.Length >= 15 && !string.IsNullOrWhiteSpace(Password)));
}

public sealed record Profile(Guid Id, string Email, string DisplayName, string Locale,
    string Theme, string Unit, string TimeZone, bool Onboarded)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Entitlements? Entitlements { get; init; }

    internal static Profile From(ApplicationUser user)
    {
        var profile = user.Profile!;
        return new(user.Id, user.Email!, profile.DisplayName, profile.Locale,
            profile.Theme, profile.Unit, profile.TimeZone, profile.Onboarded);
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record UpdateProfile(string DisplayName, string Locale, string Theme, string Unit, string TimeZone)
{
    internal bool IsValid() =>
        DisplayName?.Trim() is { Length: > 0 and <= 64 } && !DisplayName.Any(char.IsControl) &&
        Locale is "ru" or "en" && Theme is "dark" or "light" && Unit is "kg" or "lb" &&
        TimeZone is { Length: > 0 and <= 128 } &&
        (TimeZone == "UTC" || (TimeZone.Contains('/') &&
            TimeZoneInfo.TryFindSystemTimeZoneById(TimeZone, out var zone) && zone.HasIanaId));
}
