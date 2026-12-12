using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using EnixFit.Exercises;
using EnixFit.Programs;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Training;

public static class TrainingEndpoints
{
    public static void MapTrainingEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var training = endpoints.MapGroup("/api/v1/training").WithTags("Training")
            .RequireAuthorization().RequireRateLimiting("training")
            .ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);
        training.MapGet("", LogAsync).WithName("GetTrainingLog").Produces<TrainingLog>();
        training.MapGet("/{id:guid}", GetSessionAsync).WithName("GetWorkoutSession")
            .Produces<WorkoutSession>().ProducesProblem(400).ProducesProblem(404);
        training.MapPost("/operations", ApplyAsync).WithName("ApplyWorkoutOperation")
            .Produces<WorkoutSession>().ProducesProblem(400).ProducesProblem(404)
            .ProducesProblem(409).ProducesProblem(413);
        training.MapImports();
    }

    private static Guid OwnerId(HttpContext http) =>
        Guid.Parse(http.User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static async Task<IResult> LogAsync(HttpContext http, TrainingStore db, CancellationToken token)
    {
        var owner = OwnerId(http);
        // A single query keeps the active session and the history on one database snapshot.
        var rows = await db.Sessions.AsNoTracking().Where(row => row.OwnerId == owner && row.Status != "discarded")
            .OrderByDescending(row => row.FinishedAt == null).ThenByDescending(row => row.FinishedAt)
            .ThenByDescending(row => row.Id).Take(51).ToArrayAsync(token);
        var active = rows.SingleOrDefault(row => row.Status is "active" or "paused");
        return Results.Ok(new TrainingLog(owner, active?.ToSession(), rows.Where(row => row.Status == "completed")
            .Take(50).Select(row => row.ToSession()).ToArray()));
    }

    private static async Task<IResult> GetSessionAsync(Guid id,
        [FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        HttpContext http, TrainingStore db, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        var row = await db.Sessions.AsNoTracking().SingleOrDefaultAsync(
            item => item.OwnerId == owner && item.Id == id, token);
        return row == null ? Results.NotFound() : Results.Ok(row.ToSession());
    }

    private static async Task<IResult> ApplyAsync([FromHeader(Name = "X-Expected-Actor")] Guid expectedActor,
        WorkoutCommand command, HttpContext http, TrainingStore db, IExerciseLookup lookup,
        IPlanRuns plans, IWorkoutAdjustments adjustments, TimeProvider clock, CancellationToken token)
    {
        var owner = OwnerId(http);
        if (owner != expectedActor) return Results.StatusCode(403);
        if (!WorkoutRules.ValidShape(command)) return Results.BadRequest();

        var fingerprint = CommandFingerprint.Compute(command);
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        var counter = await db.LockAsync(owner, token);
        var receipt = await db.Operations.AsNoTracking().SingleOrDefaultAsync(
            row => row.OwnerId == owner && row.OperationId == command.OperationId, token);
        if (receipt != null && !CryptographicOperations.FixedTimeEquals(receipt.Fingerprint, fingerprint))
            return Conflict(http, "operation_reused");

        var row = await db.Sessions.SingleOrDefaultAsync(
            row => row.OwnerId == owner && row.Id == command.SessionId, token);
        if (receipt != null)
        {
            if (row == null) return Results.NotFound();
            await transaction.CommitAsync(token);
            return Acknowledge(http, receipt, row);
        }

        var now = DateTimeOffset.FromUnixTimeMilliseconds(clock.GetUtcNow().ToUnixTimeMilliseconds());
        var occurredAt = command.OccurredAt ?? now;
        if (occurredAt < DateTimeOffset.UnixEpoch || occurredAt > now.AddMinutes(5))
            return Results.BadRequest();
        occurredAt = DateTimeOffset.FromUnixTimeMilliseconds(occurredAt.ToUnixTimeMilliseconds());
        if (command.Action == "start")
        {
            if (row != null) return Conflict(http, "session_exists");
            if (await db.Sessions.AnyAsync(item => item.OwnerId == owner &&
                (item.Status == "active" || item.Status == "paused"), token))
                return Conflict(http, "already_active");
            if (command.RepeatedFrom is Guid source && !await db.Sessions.AnyAsync(
                item => item.OwnerId == owner && item.Id == source && item.Status == "completed", token))
                return Results.NotFound();

            row = new SessionRow
            {
                OwnerId = owner,
                Id = command.SessionId,
                StartedAt = occurredAt,
                Unit = command.Unit,
                TimeZone = command.TimeZone,
                RepeatedFrom = command.RepeatedFrom
            };
            db.Sessions.Add(row);
        }
        else
        {
            if (row == null) return Results.NotFound();
            if (row.Revision != command.BaseRevision) return Conflict(http, "stale_revision");
            if (!WorkoutRules.Allows(row.Status, command.Action)) return Conflict(http, "invalid_transition");
            if (row.Unit != command.Unit || row.TimeZone != command.TimeZone ||
                row.RepeatedFrom != command.RepeatedFrom)
                return Conflict(http, "immutable_metadata");

            var last = await db.Operations.Where(item => item.OwnerId == owner && item.SessionId == row.Id &&
                item.Revision == row.Revision).Select(item => item.OccurredAt).SingleAsync(token);
            if (occurredAt < last)
            {
                if (command.OccurredAt != null) return Conflict(http, "out_of_order");
                // A device clock slightly ahead must not block a later online command.
                occurredAt = last;
            }
        }

        var previous = row.Revision == 0 ? null : row.ReadContent();
        var snapshots = await SessionChanges.ResolveAsync(owner, command.Data, previous, lookup, token);
        if (snapshots == null) return Results.NotFound();
        for (var i = 0; i < snapshots.Length; i++)
        {
            if (command.Data.Entries[i].Sets.Any(set => !WorkoutRules.ValidSet(set, snapshots[i].Load)))
                return Results.BadRequest();
        }
        PlanSnapshot? startedPlan = null;
        try
        {
            if (command.Plan is { } reference)
            {
                startedPlan = await plans.StartAsync(transaction.GetDbTransaction(), owner, row.Id,
                    reference, occurredAt, row.Unit, row.TimeZone, token);
                var targets = await adjustments.ApplyAsync(transaction.GetDbTransaction(), owner, row.Id,
                    startedPlan, row.Unit, command.AdjustmentIds ?? [], token);
                if (targets == null) return Conflict(http, "adjustment_changed");
                if (targets.Length > 0) startedPlan = startedPlan with { Adjustments = targets };
                if (!WorkoutRules.MatchesPlan(command.Data, startedPlan)) return Results.BadRequest();
            }
            if (previous?.Plan is { } plan && command.Action is "finish" or "discard")
                await plans.CloseAsync(transaction.GetDbTransaction(), owner, row.Id, plan.Reference,
                    command.Action == "finish", token);
        }
        catch (ProgramFault fault)
        {
            if (command.AdjustmentIds is { Length: > 0 } && fault.Status == 409)
                return Conflict(http, "adjustment_changed");
            return Results.Problem(statusCode: fault.Status, extensions: new Dictionary<string, object?>
            {
                ["code"] = fault.Code,
                ["traceId"] = http.TraceIdentifier
            });
        }
        SessionChanges.Apply(row, command, snapshots, previous, occurredAt, startedPlan);
        receipt = new OperationReceipt
        {
            OwnerId = owner,
            SessionId = row.Id,
            OperationId = command.OperationId,
            Action = command.Action,
            Fingerprint = fingerprint,
            Sequence = ++counter.Sequence,
            Revision = row.Revision,
            OccurredAt = occurredAt,
            AppliedAt = now
        };
        db.Operations.Add(receipt);
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return Acknowledge(http, receipt, row);
    }

    private static IResult Acknowledge(HttpContext http, OperationReceipt receipt, SessionRow row)
    {
        // Replays carry the original receipt, but must never rewind a newer session.
        http.Response.Headers["X-Operation-Id"] = receipt.OperationId.ToString();
        http.Response.Headers["X-Applied-Revision"] = receipt.Revision.ToString(CultureInfo.InvariantCulture);
        return Results.Ok(row.ToSession());
    }

    private static IResult Conflict(HttpContext http, string code) => Results.Problem(statusCode: 409,
        extensions: new Dictionary<string, object?> { ["code"] = code, ["traceId"] = http.TraceIdentifier });
}
