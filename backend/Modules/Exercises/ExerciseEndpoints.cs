using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace EnixFit.Exercises;

public static class ExerciseEndpoints
{
    public static void MapExerciseEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1").WithTags("Exercises")
            .RequireAuthorization().RequireRateLimiting("library")
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        group.MapGet("/library", LibraryAsync).WithName("GetLibrary").Produces<Library>();
        group.MapPost("/exercises", AddExerciseAsync).WithName("AddExercise")
            .Produces<Exercise>().ProducesProblem(400);
        group.MapPut("/exercises/{id:guid}/note", SaveNoteAsync).WithName("SaveExerciseNote")
            .Produces<ExerciseNote>().ProducesProblem(400).ProducesProblem(404);
        group.MapPost("/gyms", AddGymAsync).WithName("AddGym")
            .Produces<Gym>().ProducesProblem(400);
        group.MapPut("/gyms/{id:guid}", UpdateGymAsync).WithName("UpdateGym")
            .Produces<Gym>().ProducesProblem(400).ProducesProblem(404).ProducesProblem(409);
    }

    // The cookie handler has already validated the session and its subject.
    private static Guid OwnerId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> LibraryAsync(ClaimsPrincipal user, ExerciseStore db,
        EditorialCatalog catalog, CancellationToken token)
    {
        var owner = OwnerId(user);
        var personal = await db.CustomExercises.AsNoTracking().Where(row => row.OwnerId == owner)
            .OrderBy(row => row.Name).ThenBy(row => row.Id).ToArrayAsync(token);
        var gyms = await db.Gyms.AsNoTracking().Where(row => row.OwnerId == owner).Include(row => row.Items)
            .OrderBy(row => row.Name).ThenBy(row => row.Id).ToArrayAsync(token);
        var notes = await db.Notes.Where(row => row.OwnerId == owner).OrderBy(row => row.ExerciseId)
            .Select(row => new ExerciseNote(row.ExerciseId, row.Text)).ToArrayAsync(token);
        return Results.Ok(new Library(owner, [.. catalog.Exercises, .. personal.Select(Exercise.From)],
            gyms.Select(Gym.From).ToArray(), notes));
    }

    private static async Task<IResult> AddExerciseAsync(NewExercise input, ClaimsPrincipal user,
        ExerciseStore db, CancellationToken token)
    {
        if (!input.IsValid()) return Results.BadRequest();
        var row = new CustomExercise
        {
            Id = Guid.NewGuid(),
            OwnerId = OwnerId(user),
            Name = input.Name.Trim(),
            Muscle = input.Muscle,
            Equipment = input.Equipment,
            Movement = input.Movement,
            Load = input.Load,
            Instructions = input.Instructions.Trim()
        };
        db.CustomExercises.Add(row);
        await db.SaveChangesAsync(token);
        return Results.Ok(Exercise.From(row));
    }

    private static async Task<IResult> SaveNoteAsync(Guid id, SaveNote input, ClaimsPrincipal user,
        EditorialCatalog catalog, ExerciseStore db, CancellationToken token)
    {
        if (!ExerciseRules.IsText(input.Text, 2000)) return Results.BadRequest();
        var owner = OwnerId(user);
        if (!catalog.Contains(id) && !await db.CustomExercises.AnyAsync(
            row => row.OwnerId == owner && row.Id == id, token))
            return Results.NotFound();

        var text = input.Text.Trim();
        if (text.Length == 0)
        {
            await db.Notes.Where(row => row.OwnerId == owner && row.ExerciseId == id)
                .ExecuteDeleteAsync(token);
        }
        else
        {
            // A single parameterized PostgreSQL upsert avoids a race on first write.
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO exercises."Notes" ("OwnerId", "ExerciseId", "Text")
                VALUES ({owner}, {id}, {text})
                ON CONFLICT ("OwnerId", "ExerciseId") DO UPDATE SET "Text" = EXCLUDED."Text"
                """, token);
        }
        return Results.Ok(new ExerciseNote(id, text));
    }

    private static async Task<IResult> AddGymAsync(NewGym input, ClaimsPrincipal user, ExerciseStore db,
        CancellationToken token)
    {
        if (!input.IsValid()) return Results.BadRequest();
        var gym = new GymProfile { Id = Guid.NewGuid(), OwnerId = OwnerId(user) };
        ApplyGym(gym, input);
        db.Gyms.Add(gym);
        await db.SaveChangesAsync(token);
        return Results.Ok(Gym.From(gym));
    }

    private static async Task<IResult> UpdateGymAsync(Guid id, NewGym input, ClaimsPrincipal user,
        ExerciseStore db, CancellationToken token)
    {
        if (!input.IsValid()) return Results.BadRequest();
        var owner = OwnerId(user);
        var gym = await db.Gyms.Include(row => row.Items)
            .SingleOrDefaultAsync(row => row.OwnerId == owner && row.Id == id, token);
        if (gym == null) return Results.NotFound();
        ApplyGym(gym, input);
        try
        {
            await db.SaveChangesAsync(token);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Results.Conflict();
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_GymItems" })
        {
            return Results.Conflict();
        }
        return Results.Ok(Gym.From(gym));
    }

    private static void ApplyGym(GymProfile gym, NewGym input)
    {
        gym.Name = input.Name.Trim();
        gym.Revision++;
        gym.Items.RemoveAll(row => !input.Items.Any(item => item.Equipment == row.Equipment));
        for (var index = 0; index < input.Items.Length; index++)
        {
            var item = input.Items[index];
            var row = gym.Items.SingleOrDefault(current => current.Equipment == item.Equipment);
            if (row == null)
            {
                row = new GymEquipment { Equipment = item.Equipment };
                gym.Items.Add(row);
            }
            row.Position = index;
            row.Unit = item.Unit;
            row.Weights = item.Weights.Order().ToArray();
        }
    }
}
