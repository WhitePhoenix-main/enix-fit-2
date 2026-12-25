using System.Data.Common;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Training;

internal sealed class CoachPlanWorkouts(TrainingStore db) : ICoachWorkouts
{
    private sealed record Totals(Guid Id, Guid AssignmentId, int Revision, DateTimeOffset StartedAt,
        string TimeZone, string Unit, int PlannedSets, int CompletedSets, int Reps);

    private sealed record Performed(Guid AssignmentId, string Unit, Guid ExerciseId, int Position, int SetNumber,
        string Kind, string Side, string Load, decimal? Weight, int? Reps);

    private async Task JoinAsync(DbTransaction tx, CancellationToken token)
    {
        if (db.Database.CurrentTransaction?.GetDbTransaction() == tx) return;
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
    }

    // Coaching supplies only scopes with current consent. Select the authorized revision
    // and its assigned goals in the same transaction, without materializing session content.
    public async Task<CoachFacts?> ReadSetsAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, Guid workoutId,
        int revision, CancellationToken token)
    {
        if (plans.Length == 0 || owner == Guid.Empty || workoutId == Guid.Empty || revision < 1) return null;
        await JoinAsync(tx, token);
        var programIds = plans.Select(p => p.ProgramId.ToString("D")).ToArray();
        var versions = plans.Select(p => p.ManagedVersion).ToArray();
        var assignmentIds = plans.Select(p => p.AssignmentId).ToArray();
        // Ordinals belong to the immutable launch plan. A reordered, omitted or
        // additional row never changes the numbers of the other assigned sets.
        var rows = await db.Database.SqlQuery<Performed>($"""
            SELECT a.assignment_id AS "AssignmentId", s."Unit", (m.item->>'exerciseId')::uuid AS "ExerciseId",
                   p.item_no::int AS "Position", g.set_no::int AS "SetNumber",
                   x.value->>'kind' AS "Kind", x.value->>'side' AS "Side", e.snapshot->>'load' AS "Load",
                   (x.value->>'weight')::numeric AS "Weight", (x.value->>'reps')::int AS "Reps"
            FROM training."Sessions" AS s
            JOIN unnest({programIds}::text[], {versions}::integer[], {assignmentIds}::uuid[])
                AS a(program_id, max_version, assignment_id)
              ON (s."Content"->'plan'->'reference'->>'programId') = a.program_id
             AND (s."Content"->'plan'->'reference'->>'version')::int BETWEEN 1 AND a.max_version
            CROSS JOIN LATERAL jsonb_array_elements(s."Content"->'plan'->'day'->'items')
                WITH ORDINALITY AS p(item, item_no)
            JOIN LATERAL jsonb_array_elements(s."Content"->'data'->'entries') AS m(item)
              ON (m.item->>'id') = (p.item->>'id')
             AND (m.item->>'exerciseId') IN (p.item->>'exerciseId', p.item->>'alternativeId')
            JOIN LATERAL jsonb_array_elements(s."Content"->'snapshots') AS e(snapshot)
              ON (e.snapshot->>'entryId') = (m.item->>'id')
             AND (e.snapshot->>'exerciseId') = (m.item->>'exerciseId')
            CROSS JOIN LATERAL jsonb_array_elements(p.item->'sets') WITH ORDINALITY AS g(goal, set_no)
            JOIN LATERAL jsonb_array_elements(m.item->'sets') AS x(value)
              ON (x.value->>'id') = (g.goal->>'id') AND (x.value->>'kind') = (g.goal->>'kind')
            WHERE s."OwnerId" = {owner} AND s."Id" = {workoutId} AND s."Revision" = {revision}
              AND s."Status" = 'completed' AND s."FinishedAt" IS NOT NULL
              AND x.value->>'done' = 'true' AND (x.value->>'skipped') IS DISTINCT FROM 'true'
              AND x.value->>'structure' = 'regular'
              AND ((x.value->>'weight') IS NOT NULL OR (x.value->>'reps') IS NOT NULL)
            ORDER BY p.item_no, g.set_no
            """).ToArrayAsync(token);
        if (rows.Length == 0) return null;
        return new CoachFacts(rows[0].AssignmentId, rows[0].Unit,
            rows.Select(row => new CoachPerformedSet(row.ExerciseId, row.Position, row.SetNumber,
                row.Kind, row.Side, row.Load, row.Weight, row.Reps)).ToArray());
    }

    public async Task<CoachWorkout[]> ReadAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, bool write,
        CancellationToken token)
    {
        if (plans.Length == 0) return [];
        await JoinAsync(tx, token);
        if (write) await db.LockAsync(owner, token);

        var programIds = plans.Select(p => p.ProgramId.ToString("D")).ToArray();
        var versions = plans.Select(p => p.ManagedVersion).ToArray();
        var assignmentIds = plans.Select(p => p.AssignmentId).ToArray();
        // Join against the immutable launch snapshot. Count only currently completed sets
        // on the assigned position and its allowed movements, including its alternative.
        // No titles, free-form fields, exercise lists or self-assessments leave PostgreSQL.
        var rows = await db.Database.SqlQuery<Totals>($"""
            SELECT s."Id", a.assignment_id AS "AssignmentId", s."Revision", s."StartedAt",
                   s."TimeZone", s."Unit", goals.planned AS "PlannedSets",
                   actual.completed AS "CompletedSets", actual.reps AS "Reps"
            FROM training."Sessions" AS s
            JOIN unnest({programIds}::text[], {versions}::integer[], {assignmentIds}::uuid[])
                AS a(program_id, max_version, assignment_id)
              ON (s."Content"->'plan'->'reference'->>'programId') = a.program_id
             AND (s."Content"->'plan'->'reference'->>'version')::int BETWEEN 1 AND a.max_version
            CROSS JOIN LATERAL (
                SELECT sum(jsonb_array_length(p.item->'sets'))::int AS planned
                FROM jsonb_array_elements(s."Content"->'plan'->'day'->'items') AS p(item)
            ) AS goals
            CROSS JOIN LATERAL (
                SELECT count(*)::int AS completed, sum(COALESCE((x.value->>'reps')::int, 0))::int AS reps
                FROM jsonb_array_elements(s."Content"->'data'->'entries') AS m(item)
                JOIN jsonb_array_elements(s."Content"->'plan'->'day'->'items') AS p(item)
                  ON (m.item->>'id') = (p.item->>'id')
                 AND (m.item->>'exerciseId') IN (p.item->>'exerciseId', p.item->>'alternativeId')
                CROSS JOIN LATERAL jsonb_array_elements(m.item->'sets') AS x(value)
                WHERE x.value->>'done' = 'true'
            ) AS actual
            WHERE s."OwnerId" = {owner} AND s."Status" = 'completed' AND s."FinishedAt" IS NOT NULL
              AND actual.completed > 0
            ORDER BY s."StartedAt" DESC, s."Id" DESC
            """).ToArrayAsync(token);
        return rows.Select(row => new CoachWorkout(row.Id, row.AssignmentId, row.Revision,
            DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(row.StartedAt,
                TimeZoneInfo.FindSystemTimeZoneById(row.TimeZone)).DateTime),
            row.Unit, row.PlannedSets, row.CompletedSets, row.Reps)).ToArray();
    }
}
