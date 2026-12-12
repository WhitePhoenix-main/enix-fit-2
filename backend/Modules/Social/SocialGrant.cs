namespace EnixFit.Social;

internal sealed class SocialGrant
{
    public Guid Id { get; set; }
    public Guid ContactId { get; set; }
    public Guid SenderId { get; set; }
    public Guid RecipientId { get; set; }
    public Guid ProgramId { get; set; }
    public int Version { get; set; }
    public required string Name { get; set; }
    public required string Snapshot { get; set; }
    public Guid? CopyId { get; set; }

    public SocialShare ToView(Guid userId)
    {
        if (userId != SenderId && userId != RecipientId) throw new SocialFault(404, "not_found");
        return new(Id, ContactId, userId == SenderId, Name, Version, userId == RecipientId ? CopyId : null);
    }
}
