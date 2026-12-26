using EnixFit.Progression;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    [Fact]
    public async Task SeedReviewUpgrade()
    {
        var token = TestContext.Current.CancellationToken;
        var nonce = Environment.GetEnvironmentVariable("ENIX_UPGRADE_RUN")!;
        Assert.True(Guid.TryParseExact(nonce, "N", out _));
        var db = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ENIX_TEST_POSTGRES"));
        Assert.Equal("enix_load_" + nonce + "_test", db.Database);
        Assert.Equal("load_" + nonce, db.Username);
        Assert.Equal("127.0.0.1", db.Host);
        Assert.Equal(55439, db.Port);
        Assert.Equal("ENIX-PROG-01", EnixEngine.RuleVersion);
        await using var app = await MigratedAppAsync(token, environment: Environments.Development);
        using var first = Browser(app);
        using var second = Browser(app);
        var coach = await UpgradeActorAsync(first, "Coach", true, nonce, token);
        var client = await UpgradeActorAsync(second, "Client", true, nonce, token);

        var (program, _, book) = await SuggestionAsync(coach, token);
        var accept = Decide(book.Revision, Assert.Single(book.Cards).Id, 52.5m) with
        {
            OperationId = Guid.ParseExact(nonce, "N")
        };
        var accepted = await ApplyEngineAsync(coach, accept, token);
        Assert.Equal("accepted", Assert.Single(accepted.Cards).Decision);

        var (personal, _, personalBook) = await SuggestionAsync(client, token);
        var chosen = await ApplyEngineAsync(client,
            Decide(personalBook.Revision, Assert.Single(personalBook.Cards).Id, 52.5m), token);
        var active = await ApplyWorkoutAsync(client, Adjusted(personal, Assert.Single(chosen.Cards)), token);
        var sets = active.Data.Entries[0].Sets;
        for (var i = 1; i < sets.Length; i++) sets[i] = sets[i] with { Done = true };
        await ApplyWorkoutAsync(client, Next(active, "finish"), token);
        Assert.Equal("applied", Assert.Single((await EngineAsync(client, token)).Cards).Decision);

        var link = await ConnectCoachAsync(coach, client, token);
        await AssignCoachAsync(coach, client, link, program.Id, program.Version, token);
        var assigned = Assert.Single(await ProgramsAsync(client, token), row => row.Id != personal.Id);
        await PerformAsync(client, assigned, token);
        Assert.Single((await CoachRoomAsync(coach, link, token)).Workouts);
        Assert.Equal(4, (await LogAsync(client, token)).History.Length);
        Assert.Equal(2, (await LogAsync(coach, token)).History.Length);
    }
}
