using System.Net;
using System.Text.Json;
using EnixFit.Exercises;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;
using static EnixFit.Api.Tests.BrowserSecurityTests;

namespace EnixFit.Api.Tests;

public sealed class CatalogTests
{
    [Fact]
    public void EditorialEntriesHaveTwoTranslationsAndResolvableAlternatives()
    {
        var catalog = EditorialCatalog.Load();
        Assert.NotEmpty(catalog.Exercises);
        foreach (var exercise in catalog.Exercises)
        {
            Assert.False(exercise.Custom);
            Assert.NotEqual(exercise.Ru.Name, exercise.En.Name);
            Assert.NotEmpty(exercise.Ru.Mistakes);
            Assert.NotEmpty(exercise.En.Steps);
            Assert.All(exercise.Alternatives, id => Assert.True(catalog.Contains(id)));
        }
    }

    [Theory]
    [InlineData("barbellRow", "horizontalPull", "barbell", "total", "dumbbellRow")]
    [InlineData("dumbbellRow", "horizontalPull", "dumbbell", "perDumbbell", "barbellRow")]
    [InlineData("latPulldown", "verticalPull", "cable", "total", "pullup")]
    [InlineData("pullup", "verticalPull", "pullupBar", "bodyweight", "latPulldown")]
    [InlineData("romanianDeadlift", "hinge", "barbell", "total", "dumbbellRdl")]
    [InlineData("dumbbellRdl", "hinge", "dumbbell", "perDumbbell", "romanianDeadlift")]
    public void AlternativesHaveTheirOwnEquipmentAndLoadMode(string media, string movement,
        string equipment, string load, string alternative)
    {
        var entries = EditorialCatalog.Load().Exercises;
        var primary = Assert.Single(entries, row => row.Media == media);
        var other = Assert.Single(entries, row => row.Media == alternative);
        Assert.Equal(movement, primary.Movement);
        Assert.Equal(primary.Movement, other.Movement);
        Assert.Equal(equipment, Assert.Single(primary.Equipment));
        Assert.Equal(load, primary.Load);
        Assert.Equal(other.Id, Assert.Single(primary.Alternatives));
        Assert.Contains(primary.Id, other.Alternatives);
        Assert.Equal(primary.Primary, other.Primary);
        Assert.Contains(movement == "hinge" ? "hamstrings" : "back", primary.Primary);
        Assert.True(new NewExercise("Private", primary.Primary[0], equipment, movement, load, "").IsValid());
        Assert.Contains(new Uri(primary.Source).Host, new[] { "www.acefitness.org", "www.strengthlog.com" });
    }

    [Fact]
    public void EditorialErrorsPreventPublication()
    {
        var entries = EditorialCatalog.Load().Exercises.ToArray();
        var original = entries[0];
        foreach (var invalid in new[] {
            original with { Id = entries[1].Id }, original with { Media = entries[1].Media }, original with { Alternatives = [original.Id] },
            original with { Alternatives = [Guid.Empty] }, original with { Secondary = original.Primary },
            original with { Custom = true }, original with { Media = "https://example.invalid" },
            original with { Source = "file:///private" }, original with { Version = 0 },
            original with { En = original.En with { Steps = [] } }
        })
        {
            entries[0] = invalid;
            Assert.Throws<InvalidDataException>(() => new EditorialCatalog(entries));
        }
    }

    [Fact]
    public void EquipmentRejectsDuplicateOrImpreciseWeights()
    {
        var item = new GymItem("dumbbell", "kg", [0.001m, 99999.999m]);
        Assert.True(item.IsValid());
        Assert.True((item with { Weights = [] }).IsValid());
        Assert.True((item with { Weights = Enumerable.Range(1, 60).Select(n => (decimal)n).ToArray() }).IsValid());
        foreach (var invalid in new[] {
            item with { Weights = [0] }, item with { Weights = [-5] }, item with { Weights = [100000m] },
            item with { Weights = [1.0001m] }, item with { Weights = [1m, 1.0m] },
            item with { Weights = Enumerable.Range(1, 61).Select(n => (decimal)n).ToArray() },
            item with { Unit = "kg/lb" }, item with { Equipment = "unsupported" }
        })
            Assert.False(invalid.IsValid());
        Assert.False(new NewGym("Gym", [item, item]).IsValid());
    }

    [Theory]
    [InlineData("bodyweight")]
    [InlineData("perDumbbell")]
    [InlineData("total")]
    [InlineData("added")]
    [InlineData("assisted")]
    public void LoadModesRemainDistinct(string load)
    {
        var input = new NewExercise("Name", "back", "pullupBar", "pull", load, "");
        Assert.True(input.IsValid());
        Assert.False((input with { Load = "unrecognized" }).IsValid());
    }

    [Fact]
    public async Task PrivateLibraryRequiresSessionAndOpenApiDescribesProtection()
    {
        var token = TestContext.Current.CancellationToken;
        await using var app = new ApiFactory(environment: Environments.Development);
        using var client = Browser(app);
        using var denied = await client.GetAsync("/api/v1/library", token);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.True(denied.Headers.CacheControl?.NoStore);
        using var document = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", token));
        var paths = document.RootElement.GetProperty("paths");
        var library = paths.GetProperty("/api/v1/library").GetProperty("get");
        var cookie = document.RootElement.GetProperty("components").GetProperty("securitySchemes").GetProperty("Session");
        Assert.Equal("__Host-enix", cookie.GetProperty("name").GetString());
        Assert.True(library.GetProperty("security")[0].TryGetProperty("Session", out _));
        var note = paths.GetProperty("/api/v1/exercises/{id}/note").GetProperty("put");
        Assert.Contains(note.GetProperty("parameters").EnumerateArray(),
            p => p.GetProperty("name").GetString() == "X-CSRF-TOKEN" && p.GetProperty("required").GetBoolean());
        Assert.True(note.GetProperty("responses").TryGetProperty("404", out _));
    }

    [Fact]
    public async Task ExerciseMigrationMatchesCurrentModel()
    {
        await using var app = new ApiFactory();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ExerciseStore>();
        Assert.NotEmpty(db.Database.GetMigrations());
        Assert.False(db.Database.HasPendingModelChanges());
    }
}
