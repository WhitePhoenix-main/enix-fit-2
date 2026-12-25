using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;

namespace EnixFit.Coaching;

internal static class CoachingRules
{
    internal static CoachingFault Missing() => new(404, "not_found");
    internal static CoachingFault Conflict(string code) => new(409, code);
    private static CoachingFault Invalid() => new(400, "invalid_request");

    public static void Validate(CoachCommand c)
    {
        if (c.OperationId == Guid.Empty || c.BaseRevision < 0 || c.Id == Guid.Empty ||
            c.ProgramId == Guid.Empty || c.WorkoutId == Guid.Empty || c.Version is <= 0 ||
            c.Results == false && (c.Feedback == true || c.SetDetails == true))
            throw Invalid();

        // Construct the only allowed shape for this action. Reject all unexpected non-null fields.
        var empty = new CoachCommand(c.OperationId, c.BaseRevision, c.Action, null, null, null, null, null,
            null, null, null, null, null);
        var allowed = c.Action switch
        {
            "invite" when c.Code != null && c.Alias != null => empty with { Code = c.Code, Alias = c.Alias },
            "claim" when c.Code != null && c.Alias != null && c.Results != null && c.Feedback != null =>
                empty with { Code = c.Code, Alias = c.Alias, Results = c.Results, Feedback = c.Feedback },
            "cancelInvite" or "accept" or "decline" or "cancel" or "revoke" or "take" or "seen" or
                "approve" or "reject" or "withdraw" when c.Id != null => empty with { Id = c.Id },
            "permissions" when c.Id != null && c.Results != null && c.Feedback != null =>
                empty with { Id = c.Id, Results = c.Results, Feedback = c.Feedback, SetDetails = c.SetDetails },
            "assign" when c.Id != null && c.ProgramId != null && c.Version != null =>
                empty with { Id = c.Id, ProgramId = c.ProgramId, Version = c.Version },
            "comment" when c.Id != null && c.WorkoutId != null && c.Version != null && c.Text != null =>
                empty with { Id = c.Id, WorkoutId = c.WorkoutId, Version = c.Version, Text = c.Text },
            "propose" when c.Id != null && c.Edit != null => empty with { Id = c.Id, Edit = c.Edit },
            _ => throw Invalid()
        };
        if (c != allowed || c.Alias != null && !Plain(c.Alias, 36) || c.Text != null && !Plain(c.Text, 700))
            throw Invalid();
        if (c.Code is { } code && (code.Length != 64 || code.AsSpan().ContainsAnyExcept("0123456789abcdef")))
            throw c.Action == "claim" ? Missing() : Invalid();
        if (c.Edit is { } edit && (edit.SlotId == Guid.Empty || edit.GoalId == Guid.Empty ||
            edit.ProgramRevision < 1 || edit.RepsMin < 1 || edit.RepsMax > 999 || edit.RepsMin > edit.RepsMax ||
            edit.Weight is { } weight && (weight is < 0 or > 49999.999m || decimal.Round(weight, 3) != weight)))
            throw Invalid();
    }

    private static bool Plain(string text, int limit) =>
        text.Trim().Length is > 0 && text.Trim().Length <= limit && !text.Any(char.IsControl);

    public static byte[] Digest(string code)
    {
        var secret = Convert.FromHexString(code);
        try { return SHA256.HashData(secret); }
        finally { CryptographicOperations.ZeroMemory(secret); }
    }

    public static byte[] Fingerprint(CoachCommand command)
    {
        var edit = command.Edit;
        if (edit?.Weight is { } weight)
            edit = edit with
            {
                Weight = decimal.Parse(weight.ToString("0.###", CultureInfo.InvariantCulture), CultureInfo.InvariantCulture)
            };
        return SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command with
        {
            Code = command.Code == null ? null : Convert.ToHexStringLower(Digest(command.Code)),
            Edit = edit
        }));
    }
}
