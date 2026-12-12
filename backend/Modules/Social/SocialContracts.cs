using System.Text.Json.Serialization;
using EnixFit.Programs;

namespace EnixFit.Social;

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SocialBook(Guid UserId, int Revision, bool ShowName, SocialInvite? Invite,
    SocialContact[] Contacts, SocialShare[] Shares);

public sealed record SocialInvite(Guid Id, string Alias, DateTimeOffset ExpiresAt);

public sealed record SocialContact(Guid Id, string Status, string Alias, string MyAlias, string? DisplayName);

[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SocialShare(Guid Id, Guid ContactId, bool Sent, string Name, int Version, Guid? CopyId);

public sealed record SharePreview(Guid UserId, SocialShare Share, ProgramPlan Plan, PlanExerciseName[] Exercises);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record SocialCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int BaseRevision,
    [property: JsonRequired] string Action,
    [property: JsonRequired] Guid? Id,
    [property: JsonRequired] string? Code,
    [property: JsonRequired] string? Alias,
    [property: JsonRequired] bool? ShowName,
    [property: JsonRequired] Guid? ProgramId,
    [property: JsonRequired] int? Version)
{
    // The generated record formatter would include the one-time invitation secret.
    public override string ToString() => nameof(SocialCommand);
}

internal sealed class SocialFault(int status, string code) : Exception(code)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
