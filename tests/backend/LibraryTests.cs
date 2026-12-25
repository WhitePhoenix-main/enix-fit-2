using System.Net;
using System.Net.Http.Json;
using EnixFit.Exercises;
using EnixFit.Identity;
using EnixFit.Programs;
using EnixFit.Progression;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed partial class PostgresTests
{
    private sealed record LibraryOwner(HttpClient Client, Guid Id, string Csrf)
    {
        public async Task<Library> ReadAsync(CancellationToken token)
        {
            using var response = await Client.GetAsync("/api/v1/library", token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            var library = (await response.Content.ReadFromJsonAsync<Library>(token))!;
            Assert.Equal(Id, library.UserId);
            return library;
        }

        public async Task<T> SaveAsync<T>(string path, object input, CancellationToken token)
        {
            using var response = await SendAsync(Client, path, Csrf, input, token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<T>(token))!;
        }

        public async Task RejectAsync(string path, object input, HttpStatusCode expected, CancellationToken token)
        {
            using var response = await SendAsync(Client, path, Csrf, input, token);
            Assert.Equal(expected, response.StatusCode);
        }
    }

    private static async Task WithOwnersAsync(Func<LibraryOwner, LibraryOwner, CancellationToken, Task> test,
        Action<IServiceCollection>? configure = null)
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = await MigratedAppAsync(token, configure);
        await using var scope = app.Services.CreateAsyncScope();
        var identity = scope.ServiceProvider.GetRequiredService<IdentityStore>();
        var exercises = scope.ServiceProvider.GetRequiredService<ExerciseStore>();
        var emails = new List<string>();
        var ids = new List<Guid>();
        async Task<LibraryOwner> RegisterAsync(HttpClient client)
        {
            var email = $"{Guid.NewGuid():N}@example.invalid";
            emails.Add(email);
            var start = await CsrfAsync(client, token);
            var body = new { email, password = Guid.NewGuid().ToString("N") };
            using var created = await SendAsync(client, "auth/register", start.Token, body, token);
            Assert.Equal(HttpStatusCode.OK, created.StatusCode);
            var profile = (await created.Content.ReadFromJsonAsync<Profile>(token))!;
            ids.Add(profile.Id);
            return new(client, profile.Id, (await CsrfAsync(client, token)).Token);
        }

        using var first = Browser(app);
        using var second = Browser(app);
        try
        {
            await test(await RegisterAsync(first), await RegisterAsync(second), token);
        }
        finally
        {
            await identity.Users.Where(user => emails.Contains(user.Email!)).ExecuteDeleteAsync(CancellationToken.None);
        }
        Assert.False(await exercises.CustomExercises.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await exercises.Notes.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await exercises.Gyms.AnyAsync(row => ids.Contains(row.OwnerId), token));
        var programs = scope.ServiceProvider.GetRequiredService<ProgramStore>();
        Assert.False(await programs.Programs.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await programs.Cycles.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await programs.Versions.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await programs.Operations.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await programs.PrimaryPrograms.AnyAsync(row => ids.Contains(row.OwnerId), token));
        var progression = scope.ServiceProvider.GetRequiredService<ProgressionStore>();
        Assert.False(await progression.States.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await progression.Cards.AnyAsync(row => ids.Contains(row.OwnerId), token));
        Assert.False(await progression.Operations.AnyAsync(row => ids.Contains(row.OwnerId), token));
    }

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task ExercisesAndNotesArePrivateAndUntrustedFieldsAreRejected() => WithOwnersAsync(async (a, b, ct) =>
    {
        var library = await a.ReadAsync(ct);
        Assert.Empty(library.Notes);
        Assert.All(library.Exercises, exercise => Assert.False(exercise.Custom));
        var editorial = library.Exercises.First();
        var sharedNote = $"exercises/{editorial.Id}/note";
        var input = new NewExercise("Моя тяга", "back", "pullupBar", "pull", "assisted", "Широкий хват");
        using var csrf = await SendAsync(a.Client, "exercises", null, input, ct);
        Assert.Equal(HttpStatusCode.Forbidden, csrf.StatusCode);
        await a.RejectAsync("exercises", input with { Muscle = "invalid" }, HttpStatusCode.BadRequest, ct);
        await a.RejectAsync("exercises", input with { Instructions = new string('a', 1201) }, HttpStatusCode.BadRequest, ct);
        await a.RejectAsync("exercises", new
        {
            input.Name,
            input.Muscle,
            input.Equipment,
            input.Movement,
            input.Load,
            input.Instructions,
            ownerId = b.Id,
            media = "https://example.invalid"
        }, HttpStatusCode.BadRequest, ct);

        var custom = await a.SaveAsync<Exercise>("exercises", input, ct);
        Assert.True(custom.Custom);
        Assert.Equal(input.Name, custom.Ru.Name);
        Assert.Equal(input.Name, custom.En.Name);
        Assert.Equal(input.Load, custom.Load);
        Assert.Empty(custom.Alternatives);
        Assert.Empty(custom.Media);
        Assert.Empty(custom.Source);
        var privateNote = $"exercises/{custom.Id}/note";
        await a.SaveAsync<ExerciseNote>(sharedNote, new SaveNote("1"), ct);
        await a.SaveAsync<ExerciseNote>(sharedNote, new SaveNote("2"), ct);
        await a.SaveAsync<ExerciseNote>(privateNote, new SaveNote("  Grip's width\n30 cm  "), ct);
        await a.RejectAsync(privateNote, new SaveNote(new string('a', 2001)), HttpStatusCode.BadRequest, ct);
        await b.RejectAsync(privateNote, new SaveNote("private"), HttpStatusCode.NotFound, ct);
        await b.RejectAsync($"exercises/{Guid.NewGuid()}/note", new SaveNote(""), HttpStatusCode.NotFound, ct);
        var second = await b.ReadAsync(ct);
        Assert.Empty(second.Notes);
        Assert.DoesNotContain(second.Exercises, row => row.Id == custom.Id);
        await b.SaveAsync<ExerciseNote>(sharedNote, new SaveNote("B"), ct);
        var first = await a.ReadAsync(ct);
        Assert.Single(first.Exercises, row => row.Custom && row.Id == custom.Id);
        Assert.Equal(2, first.Notes.Length);
        Assert.Contains(new ExerciseNote(custom.Id, "Grip's width\n30 cm"), first.Notes);
        Assert.Contains(new ExerciseNote(editorial.Id, "2"), first.Notes);
        await a.SaveAsync<ExerciseNote>(sharedNote, new SaveNote(" "), ct);
        await a.SaveAsync<ExerciseNote>(sharedNote, new SaveNote(""), ct);
        Assert.Equal(custom.Id, Assert.Single((await a.ReadAsync(ct)).Notes).ExerciseId);
        Assert.Equal("B", Assert.Single((await b.ReadAsync(ct)).Notes).Text);
    });

    [Fact(Skip = "Set ENIX_TEST_POSTGRES to a disposable database ending in _test.",
        SkipUnless = nameof(HasTestDatabase))]
    [Trait("Category", "PostgreSQL")]
    public Task GymUpdatesReplaceEquipmentWithoutExposingOtherAccounts() => WithOwnersAsync(async (a, b, ct) =>
    {
        var item = new GymItem("dumbbell", "kg", [15, 5, 7.125m]);
        var input = new NewGym("Зал", [item, new GymItem("bench", "kg", [])]);
        await a.RejectAsync("gyms", input with { Items = [item, item] }, HttpStatusCode.BadRequest, ct);
        await a.RejectAsync("gyms", input with { Items = [item with { Weights = [0.0001m] }] },
            HttpStatusCode.BadRequest, ct);
        var original = await a.SaveAsync<Gym>("gyms", input, ct);
        Assert.Equal([5m, 7.125m, 15m], original.Items[0].Weights);
        var path = $"gyms/{original.Id}";
        await b.RejectAsync(path, input, HttpStatusCode.NotFound, ct);
        Assert.Empty((await b.ReadAsync(ct)).Gyms);
        var updated = new NewGym("Gym", [new GymItem("pullupBar", "lb", []),
            new GymItem("dumbbell", "lb", [99999.999m, 0.001m])]);
        var saved = await a.SaveAsync<Gym>(path, updated, ct);
        var restored = Assert.Single((await a.ReadAsync(ct)).Gyms);
        Assert.Equal(original.Id, saved.Id);
        Assert.Equal(saved.Id, restored.Id);
        Assert.Equal("Gym", restored.Name);
        Assert.Equal(2, restored.Items.Length);
        Assert.Equal("pullupBar", restored.Items[0].Equipment);
        Assert.Empty(restored.Items[0].Weights);
        Assert.Equal("dumbbell", restored.Items[1].Equipment);
        Assert.Equal("lb", restored.Items[1].Unit);
        Assert.Equal([0.001m, 99999.999m], restored.Items[1].Weights);
    });
}
