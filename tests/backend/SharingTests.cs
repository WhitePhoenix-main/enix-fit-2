using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Social;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private static IEnumerable<Guid> NestedIds(ProgramPlan plan)
    {
        foreach (var block in plan.Blocks)
        {
            yield return block.Id;
            foreach (var day in block.Days)
            {
                yield return day.Id;
                foreach (var item in day.Items)
                {
                    yield return item.Id;
                    foreach (var goal in item.Sets) yield return goal.Id;
                }
            }
        }
    }

    private static void SameTemplate(ProgramPlan expected, ProgramPlan actual)
    {
        Assert.True(ProgramRules.ValidPlan(actual));
        Assert.Equal((expected.Name, expected.Mode, expected.Unit), (actual.Name, actual.Mode, actual.Unit));
        Assert.Empty(NestedIds(expected).Intersect(NestedIds(actual)));
        Assert.Equal(expected.Blocks.Length, actual.Blocks.Length);
        foreach (var (a, b) in expected.Blocks.Zip(actual.Blocks))
        {
            Assert.Equal(a.Name, b.Name);
            Assert.Equal(a.Priorities, b.Priorities);
            Assert.Equal(a.Weeks, b.Weeks);
            Assert.Equal(a.Days.Length, b.Days.Length);
            foreach (var (source, copy) in a.Days.Zip(b.Days))
            {
                Assert.Equal((source.Name, source.Weekday), (copy.Name, copy.Weekday));
                Assert.Equal(source.Items.Length, copy.Items.Length);
                foreach (var (before, after) in source.Items.Zip(copy.Items))
                {
                    Assert.Equal(before with { Id = after.Id, Sets = after.Sets }, after);
                    Assert.Equal(before.Sets.Length, after.Sets.Length);
                    foreach (var (goal, next) in before.Sets.Zip(after.Sets))
                        Assert.Equal(goal with { Id = next.Id }, next);
                }
            }
        }
    }

    private static async Task<SocialCommand> ShareActionAsync(LibraryOwner actor, Guid contact,
        ProgramView source, CancellationToken token) =>
        SocialAction((await SocialAsync(actor, token)).Revision, "share", contact, source.Id, source.Version);

    private static async Task<SocialCommand> GrantActionAsync(LibraryOwner actor, string action, Guid id,
        CancellationToken token) => SocialAction((await SocialAsync(actor, token)).Revision, action, id);

    private static async Task RejectGrantAsync(LibraryOwner actor, SocialCommand command, string code,
        CancellationToken token)
    {
        using var response = await SendSocialAsync(actor, command, token);
        Assert.Equal(code == "not_found" ? HttpStatusCode.NotFound : HttpStatusCode.Conflict, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
        Assert.Equal(code, body.RootElement.GetProperty("code").GetString());
    }

    private static async Task DeniedGrantAsync(LibraryOwner actor, Guid id, CancellationToken token)
    {
        using var denied = await GetShareAsync(actor, id, token);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var json = JsonDocument.Parse(await denied.Content.ReadAsStringAsync(token));
        Assert.Equal("not_found", json.RootElement.GetProperty("code").GetString());
        Assert.False(json.RootElement.TryGetProperty("plan", out _));
    }

    private static async Task<SharePreview> ReadGrantAsync(LibraryOwner actor, Guid id, CancellationToken token)
    {
        using var response = await GetShareAsync(actor, id, token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        var preview = (await response.Content.ReadFromJsonAsync<SharePreview>(token))!;
        Assert.Equal(actor.Id, preview.UserId);
        Assert.Equal(id, preview.Share.Id);
        return preview;
    }

    [Fact]
    public void SharingProjectionUsesViewerLocalDayEvenAcrossCalendarBoundaries()
    {
        var name = new ExerciseText("Squat", [], []);
        var exercise = new Exercise(Guid.NewGuid(), 1, name, name, ["quads"], [], ["none"], "squat",
            "bodyweight", [], "squat", "", false);
        var shared = new SharedPlan(ExamplePlan(exercise), [new(exercise.Id, "Присед", "Squat")]);
        var instant = new DateTimeOffset(2026, 12, 31, 18, 30, 0, TimeSpan.Zero);
        var east = shared.ForViewer("Asia/Irkutsk", instant);
        var west = shared.ForViewer("America/New_York", instant);
        Assert.Equal(new DateOnly(2027, 1, 1), east.StartOn);
        Assert.Equal(new DateOnly(2026, 12, 31), west.StartOn);
        Assert.Equal("UTC", shared.Plan.TimeZone);
        Assert.Equal(NestedIds(east), NestedIds(west));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task D02_FriendGetsOnlyThePinnedProjectionAndCanEditAnIndependentCopy() =>
        WithSocialOwnersAsync(async (alice, bob, carol, ct) =>
        {
            var contact = await BefriendAsync(alice, bob, ct);
            var other = await BefriendAsync(alice, carol, ct);
            var exercises = (await alice.ReadAsync(ct)).Exercises;
            var bench = exercises.Single(e => e.Media == "bench");
            var alternate = exercises.Single(e => e.Media == "dumbbellBench");
            await alice.SaveAsync<ExerciseNote>($"exercises/{bench.Id}/note", new SaveNote("private-memo"), ct);
            var original = ExamplePlan(bench, 2, alternate.Id);
            var block = original.Blocks[0];
            var plan = original with
            {
                Name = "First version",
                Mode = "fixed",
                TimeZone = "Pacific/Auckland",
                Unit = "lb",
                StartOn = new(9997, 2, 1),
                Blocks = [block with
                {
                    Days = [block.Days[0] with { Weekday = 1 }, block.Days[1] with { Weekday = 5 }],
                    Weeks = [new(0, false), new(-15, true)]
                }]
            };
            var source = await ApplyProgramAsync(alice, Publish(plan), ct);
            source = await ApplyProgramAsync(alice, Edit(source, "skip", source.Next!.Id), ct);
            var issue = await ShareActionAsync(alice, contact, source, ct);
            var sent = Assert.Single((await ApplySocialAsync(alice, issue, ct)).Shares);
            Assert.True(sent.Sent);
            Assert.Null(sent.CopyId);
            Assert.Equal(source.Version, sent.Version);
            Assert.Equal(contact, sent.ContactId);
            Assert.NotEqual(source.Id, sent.Id);
            await RejectGrantAsync(alice, await ShareActionAsync(alice, contact, source, ct), "already_shared", ct);
            await DeniedGrantAsync(carol, sent.Id, ct);
            await DeniedGrantAsync(bob, source.Id, ct);
            using var wrong = await GetShareAsync(bob, sent.Id, ct, alice.Id);
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
            await RejectGrantAsync(carol, await GrantActionAsync(carol, "import", sent.Id, ct), "not_found", ct);
            await RejectGrantAsync(alice, await GrantActionAsync(alice, "import", sent.Id, ct), "not_found", ct);
            await RejectGrantAsync(bob, await GrantActionAsync(bob, "revoke", sent.Id, ct), "not_found", ct);

            var updated = await ApplyProgramAsync(alice, Publish(plan with { Name = "New private version" }, source), ct);
            await RejectGrantAsync(alice, await ShareActionAsync(alice, other, source, ct), "stale_program", ct);
            var sender = await ReadGrantAsync(alice, sent.Id, ct);
            Assert.Equal("Asia/Irkutsk", sender.Plan.TimeZone);
            var preview = await ReadGrantAsync(bob, sent.Id, ct);
            Assert.False(preview.Share.Sent);
            Assert.Null(preview.Share.CopyId);
            Assert.Equal("America/New_York", preview.Plan.TimeZone);
            Assert.NotEqual(source.Plan.StartOn, preview.Plan.StartOn);
            Assert.Equal(NestedIds(sender.Plan), NestedIds(preview.Plan));
            SameTemplate(plan, preview.Plan);
            Assert.Equal(new[]
            {
                new PlanExerciseName(bench.Id, bench.Ru.Name, bench.En.Name),
                new PlanExerciseName(alternate.Id, alternate.Ru.Name, alternate.En.Name)
            }, preview.Exercises);
            using var raw = await GetShareAsync(bob, sent.Id, ct);
            var json = await raw.Content.ReadAsStringAsync(ct);
            foreach (var id in source.Slots.Select(s => s.Id).Append(alice.Id).Append(source.Id).Concat(NestedIds(plan)))
                Assert.DoesNotContain(id.ToString(), json);
            foreach (var text in new[] { "private-memo", "New private version", "Pacific/Auckland", "9997-02-01",
                "programId", "senderId", "recipientId", "email", "slots", "sessionId" })
                Assert.DoesNotContain(text, json);
            Assert.Empty(await ProgramsAsync(bob, ct));
            var import = await GrantActionAsync(bob, "import", sent.Id, ct);
            var receipt = await ApplySocialAsync(bob, import, ct);
            var copyId = Assert.Single(receipt.Shares).CopyId;
            Assert.NotNull(copyId);
            var copy = Assert.Single(await ProgramsAsync(bob, ct));
            Assert.Equal(copyId, copy.Id);
            Assert.NotEqual(source.Id, copy.Id);
            Assert.Equal((1, 1), (copy.Revision, copy.Version));
            Assert.Equal(preview.Plan.TimeZone, copy.Plan.TimeZone);
            SameTemplate(preview.Plan, copy.Plan);
            SameTemplate(plan, copy.Plan);
            Assert.Equal(source.Slots.Length, copy.Slots.Length);
            Assert.Empty(source.Slots.Select(s => s.Id).Intersect(copy.Slots.Select(s => s.Id)));
            Assert.All(copy.Slots, slot =>
            {
                Assert.Equal("pending", slot.Status);
                Assert.Null(slot.SessionId);
            });
            Assert.Empty((await bob.ReadAsync(ct)).Notes);
            Assert.Null((await ReadGrantAsync(alice, sent.Id, ct)).Share.CopyId);
            var again = await ApplySocialAsync(bob, await GrantActionAsync(bob, "import", sent.Id, ct), ct);
            Assert.Equal(copyId, Assert.Single(again.Shares).CopyId);
            Assert.Single(await ProgramsAsync(bob, ct));
            var modified = await ApplyProgramAsync(bob, Publish(copy.Plan with { Name = "Bob's copy" }, copy), ct);
            Assert.Equal(2, modified.Version);
            Assert.Equal(plan.Name, (await ReadGrantAsync(alice, sent.Id, ct)).Plan.Name);
            Assert.Equal(updated.Plan.Name, (await ProgramAsync(alice, updated, ct)).Plan.Name);

            var revoke = await GrantActionAsync(alice, "revoke", sent.Id, ct);
            Assert.Empty((await ApplySocialAsync(alice, revoke, ct)).Shares);
            await DeniedGrantAsync(bob, sent.Id, ct);
            await DeniedGrantAsync(alice, sent.Id, ct);
            await RejectGrantAsync(bob, await GrantActionAsync(bob, "import", sent.Id, ct), "not_found", ct);
            Assert.Empty((await ApplySocialAsync(bob, import, ct, receipt.Revision)).Shares);
            Assert.Equal(modified.Plan.Name, Assert.Single(await ProgramsAsync(bob, ct)).Plan.Name);
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task SharingRejectsPrivateExercisesInEveryPositionAndDoesNotRevealForeignPrograms() =>
        WithSocialOwnersAsync(async (alice, bob, carol, ct) =>
        {
            var contact = await BefriendAsync(alice, bob, ct);
            var personal = await alice.SaveAsync<Exercise>("exercises",
                new NewExercise("Private movement", "back", "machine", "pull", "total", "private description"), ct);
            var editorial = (await alice.ReadAsync(ct)).Exercises.First(e => !e.Custom);
            var main = await ApplyProgramAsync(alice, Publish(ExamplePlan(personal)), ct);
            var alternate = await ApplyProgramAsync(alice,
                Publish(ExamplePlan(editorial, alternative: personal.Id)), ct);
            var before = await SocialAsync(alice, ct);
            foreach (var plan in new[] { main, alternate })
            {
                await RejectGrantAsync(alice, await ShareActionAsync(alice, contact, plan, ct), "private_exercise", ct);
                await RejectGrantAsync(bob, await ShareActionAsync(bob, contact, plan, ct), "not_found", ct);
            }
            var external = await ApplyProgramAsync(carol, Publish(ExamplePlan(editorial)), ct);
            await RejectGrantAsync(alice, await ShareActionAsync(alice, contact, external, ct), "not_found", ct);
            await RejectGrantAsync(carol, await ShareActionAsync(carol, contact, external, ct), "not_found", ct);
            var after = await SocialAsync(alice, ct);
            Assert.Equal(before.Revision, after.Revision);
            Assert.Empty(after.Shares);
            Assert.Empty((await SocialAsync(bob, ct)).Shares);
            Assert.Empty(await ProgramsAsync(bob, ct));
        });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task RemovingFriendshipRevokesGrantsBothWaysAndReconnectingDoesNotRestoreThem() =>
        WithSocialOwnersAsync(async (alice, bob, _, ct) =>
        {
            var contact = await BefriendAsync(alice, bob, ct);
            var exercise = (await alice.ReadAsync(ct)).Exercises.First(e => !e.Custom);
            var original = await ApplyProgramAsync(alice, Publish(ExamplePlan(exercise)), ct);
            var opposite = await ApplyProgramAsync(bob, Publish(ExamplePlan(exercise)), ct);
            var issue = await ShareActionAsync(alice, contact, original, ct);
            var sent = await ApplySocialAsync(alice, issue, ct);
            var outgoing = Assert.Single(sent.Shares);
            var firstProjection = await ReadGrantAsync(bob, outgoing.Id, ct);
            var reply = await ApplySocialAsync(bob, await ShareActionAsync(bob, contact, opposite, ct), ct);
            var incoming = Assert.Single(reply.Shares, s => s.Sent);
            var import = await GrantActionAsync(bob, "import", outgoing.Id, ct);
            var records = await Task.WhenAll(ApplySocialAsync(bob, import, ct), ApplySocialAsync(bob, import, ct));
            var copy = Assert.Single(records[0].Shares, s => !s.Sent).CopyId;
            Assert.NotNull(copy);
            Assert.Equal(copy, Assert.Single(records[1].Shares, s => !s.Sent).CopyId);
            Assert.Equal(2, (await ProgramsAsync(bob, ct)).Length);
            var removed = await ApplySocialAsync(alice, await GrantActionAsync(alice, "remove", contact, ct), ct);
            Assert.Empty(removed.Shares);
            Assert.Empty((await SocialAsync(bob, ct)).Shares);
            var fresh = await BefriendAsync(bob, alice, ct);
            Assert.NotEqual(contact, fresh);
            Assert.Empty((await ApplySocialAsync(alice, issue, ct, sent.Revision)).Shares);
            foreach (var id in new[] { outgoing.Id, incoming.Id })
            {
                await DeniedGrantAsync(alice, id, ct);
                await DeniedGrantAsync(bob, id, ct);
            }
            var next = await ApplySocialAsync(alice, await ShareActionAsync(alice, fresh, original, ct), ct);
            var current = Assert.Single(next.Shares);
            Assert.NotEqual(outgoing.Id, current.Id);
            var freshProjection = await ReadGrantAsync(bob, current.Id, ct);
            Assert.Null(freshProjection.Share.CopyId);
            SameTemplate(firstProjection.Plan, freshProjection.Plan);
            Assert.Contains(await ProgramsAsync(bob, ct), p => p.Id == copy);
        });

    private sealed class RejectFirstImport : SaveChangesInterceptor
    {
        public bool Rejected { get; private set; }
        public SharedPlan? Frozen { get; private set; }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            var grants = eventData.Context!.ChangeTracker.Entries<SocialGrant>().ToArray();
            var created = grants.FirstOrDefault(e => e.State == EntityState.Added);
            if (created != null)
                Frozen = JsonSerializer.Deserialize<SharedPlan>(created.Entity.Snapshot, JsonSerializerOptions.Web);
            if (!Rejected && grants.Any(entry => entry.Entity.CopyId != null))
            {
                Rejected = true;
                throw new InvalidOperationException("Synthetic failure after writing the imported program.");
            }
            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task SharingCopyAndReceiptRollbackTogetherAndAllowAnExactRetry()
    {
        var interceptor = new RejectFirstImport();
        return WithSocialOwnersAsync(async (alice, bob, _, ct) =>
        {
            var contact = await BefriendAsync(alice, bob, ct);
            var exercise = (await alice.ReadAsync(ct)).Exercises.First(e => !e.Custom);
            var plan = ExamplePlan(exercise) with { TimeZone = "Asia/Irkutsk" };
            var source = await ApplyProgramAsync(alice, Publish(plan), ct);
            var issued = await ApplySocialAsync(alice, await ShareActionAsync(alice, contact, source, ct), ct);
            Assert.NotNull(interceptor.Frozen);
            Assert.Equal(new DateOnly(1970, 1, 1), interceptor.Frozen.Plan.StartOn);
            Assert.Equal("UTC", interceptor.Frozen.Plan.TimeZone);
            SameTemplate(plan, interceptor.Frozen.Plan);
            var share = Assert.Single(issued.Shares);
            var import = await GrantActionAsync(bob, "import", share.Id, ct);
            using var refused = await SendSocialAsync(bob, import, ct);
            Assert.Equal(HttpStatusCode.InternalServerError, refused.StatusCode);
            Assert.True(interceptor.Rejected);
            Assert.Empty(await ProgramsAsync(bob, ct));
            var unchanged = await SocialAsync(bob, ct);
            Assert.Equal(import.BaseRevision, unchanged.Revision);
            Assert.Null(Assert.Single(unchanged.Shares).CopyId);
            var receipt = await ApplySocialAsync(bob, import, ct);
            var copy = Assert.Single(await ProgramsAsync(bob, ct));
            Assert.Equal(copy.Id, Assert.Single(receipt.Shares).CopyId);
            SameTemplate(source.Plan, copy.Plan);
        }, services => services.ConfigureDbContext<SocialStore>(options => options.AddInterceptors(interceptor)));
    }
}
