using System.Security.Cryptography;
using System.Text.Json;

namespace EnixFit.Social;

internal static class SocialRules
{
    public static void Validate(SocialCommand command)
    {
        if (command.OperationId == Guid.Empty || command.BaseRevision < 0 ||
            command.Id == Guid.Empty || command.ProgramId == Guid.Empty) throw Invalid();
        if (command.Action is "invite" or "claim")
        {
            if (command.Id != null || command.ProgramId != null || command.Version != null ||
                command.ShowName != null || command.Alias == null || command.Alias.Trim().Length is < 1 or > 36 ||
                command.Alias.Any(char.IsControl) || command.Code == null) throw Invalid();
            if (command.Code.Length != 64 || command.Code.AsSpan().ContainsAnyExcept("0123456789abcdef"))
                throw command.Action == "claim" ? new SocialFault(404, "not_found") : Invalid();
            return;
        }
        if (command.Code != null || command.Alias != null) throw Invalid();
        var noProgram = command.ProgramId == null && command.Version == null;
        var valid = command.Action switch
        {
            "visibility" => noProgram && command.Id == null && command.ShowName.HasValue,
            "share" => command.ProgramId.HasValue && command.Version is > 0 &&
                command.Id.HasValue && command.ShowName == null,
            "cancelInvite" or "accept" or "decline" or "cancel" or "remove" or "revoke" or "import" =>
                noProgram && command.Id.HasValue && command.ShowName == null,
            _ => false
        };
        if (!valid) throw Invalid();
    }

    private static SocialFault Invalid() => new(400, "invalid_request");

    public static byte[] Digest(string code)
    {
        var secret = Convert.FromHexString(code);
        try { return SHA256.HashData(secret); }
        finally { CryptographicOperations.ZeroMemory(secret); }
    }

    public static byte[] Fingerprint(SocialCommand command) =>
        SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command with
        {
            Code = command.Code == null ? null : Convert.ToHexStringLower(Digest(command.Code))
        }));
}
