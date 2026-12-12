using System.Data.Common;
using System.Text.Json;
using EnixFit.Programs;
using Microsoft.Extensions.DependencyInjection;

namespace EnixFit.Social;

public static class SharingModule
{
    public static void AddSharing(this IServiceCollection services) => services.AddScoped<SharingService>();
}

// Social verifies friendship and loads an active grant in the same transaction. The URL
// contains only the grant id. It cannot authorize a preview or an import.
internal sealed class SharingService(ISharingPrograms programs)
{
    public async Task<SocialGrant> IssueAsync(DbTransaction tx, Guid sender, Guid recipient, Guid contactId,
        Guid programId, int version, CancellationToken token)
    {
        if (sender == recipient) throw new SocialFault(404, "not_found");
        try
        {
            var snapshot = await programs.FreezeAsync(tx, sender, programId, version, token);
            return new SocialGrant
            {
                Id = Guid.NewGuid(),
                ContactId = contactId,
                SenderId = sender,
                RecipientId = recipient,
                ProgramId = programId,
                Version = version,
                Name = snapshot.Plan.Name,
                Snapshot = JsonSerializer.Serialize(snapshot, JsonSerializerOptions.Web)
            };
        }
        catch (ProgramFault fault)
        {
            throw new SocialFault(fault.Status, fault.Code);
        }
    }

    public SharePreview Preview(Guid owner, SocialGrant grant, string timeZone, DateTimeOffset now)
    {
        if (owner != grant.SenderId && owner != grant.RecipientId) throw new SocialFault(404, "not_found");
        try
        {
            var snapshot = Read(grant);
            return new(owner, grant.ToView(owner), snapshot.ForViewer(timeZone, now), snapshot.Exercises);
        }
        catch (ProgramFault fault)
        {
            throw new SocialFault(fault.Status, fault.Code);
        }
    }

    public async Task<Guid> ImportAsync(DbTransaction tx, Guid recipient, SocialGrant grant, string timeZone,
        DateTimeOffset now, CancellationToken token)
    {
        if (grant.RecipientId != recipient) throw new SocialFault(404, "not_found");
        if (grant.CopyId is { } existing) return existing;
        try
        {
            return await programs.ImportAsync(tx, recipient, Read(grant), timeZone, now, token);
        }
        catch (ProgramFault fault)
        {
            throw new SocialFault(fault.Status, fault.Code);
        }
    }

    private static SharedPlan Read(SocialGrant grant) =>
        JsonSerializer.Deserialize<SharedPlan>(grant.Snapshot, JsonSerializerOptions.Web)
        ?? throw new SocialFault(404, "not_found");
}
