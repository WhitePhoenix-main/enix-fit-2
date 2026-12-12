using System.Data.Common;
using EnixFit.Programs;
using Microsoft.EntityFrameworkCore;

namespace EnixFit.Training;

internal sealed class CoachPlanWorkouts(TrainingStore db) : ICoachWorkouts
{
    private sealed record Totals(Guid Id, Guid AssignmentId, int Revision, DateTimeOffset StartedAt,
        string TimeZone, string Unit, int PlannedSets, int CompletedSets, int Reps);

    public async Task<CoachWorkout[]> ReadAsync(DbTransaction tx, Guid owner, CoachPlanScope[] plans, bool write,
        CancellationToken token)
    {
        if (plans.Length == 0) return [];
        db.Database.SetDbConnection(tx.Connection!, contextOwnsConnection: false);
        await db.Database.UseTransactionAsync(tx, token);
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
