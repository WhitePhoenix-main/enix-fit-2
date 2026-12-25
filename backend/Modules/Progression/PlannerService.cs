using System.Data;
using EnixFit.Billing;
using EnixFit.Exercises;
using EnixFit.Programs;
using EnixFit.Training;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EnixFit.Progression;

internal sealed class PlannerService(ProgressionStore db, ITrainingEvidence training, IPlanPreview programs,
    IGymEvidence gyms, IPlanningCatalog catalog, TimeProvider clock, IEntitlements access) : IPlannerService
{
    public async Task<PlannerPreview> PreviewAsync(Guid owner, PlannerRequest request, CancellationToken token)
    {
        Validate(request);
        if (!(await access.GetAsync(owner, token)).Pro) throw new EngineFault(403, "feature_required");
        // All inputs come from one PostgreSQL snapshot. Never acquire writer locks,
        // allocate operation IDs, or create a mode record during a preview.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        await db.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY", token);
        var transaction = tx.GetDbTransaction();
        await training.JoinAsync(transaction, owner, false, token);
        await gyms.JoinAsync(transaction, token);

        ProgramView? program = null;
        if (request.ProgramId is Guid programId)
        {
            await programs.JoinAsync(transaction, owner, false, token);
            program = await programs.ForOwnerAsync(owner, programId, clock.GetUtcNow(), token)
                ?? throw new EngineFault(404, "not_found");
            if (program.Revision != request.BaseRevision) throw new EngineFault(409, "plan_changed");
            if (!MatchesCalendar(request, program.Plan)) throw new EngineFault(400, "invalid_request");
        }

        Gym? gym = null;
        if (request.GymId is Guid gymId)
        {
            var available = await gyms.ReadAsync(owner, [gymId], false, token);
            if (!available.TryGetValue(gymId, out var snapshot)) throw new EngineFault(404, "not_found");
            gym = snapshot.Gym;
        }
        var exercises = await catalog.ForOwnerAsync(owner, token);
        var byId = exercises.ToDictionary(exercise => exercise.Id);
        if (request.PreferredIds.Concat(request.ExcludedIds).Any(id => !byId.ContainsKey(id)))
            throw new EngineFault(404, "not_found");
        var history = await training.RecentAsync(owner, token);
        await tx.CommitAsync(token);

        token.ThrowIfCancellationRequested();
        var preview = PlannerRules.Build(owner, request, exercises, gym, history, program);
        if (preview.Draft is { } draft && (!ProgramRules.ValidPlan(draft) || !MatchesCalendar(request, draft) ||
            !ValidExercises(draft, byId) || preview.Issues.Any(issue => issue.Blocking)))
            throw new InvalidOperationException("The generated draft failed the program contract.");
        return preview;
    }

    private static bool ValidExercises(ProgramPlan plan, IReadOnlyDictionary<Guid, Exercise> catalog) =>
        plan.Blocks.SelectMany(block => block.Days).SelectMany(day => day.Items).All(item =>
            catalog.TryGetValue(item.ExerciseId, out var exercise) &&
            (item.AlternativeId == null || catalog.ContainsKey(item.AlternativeId.Value)) &&
            (exercise.Load != "bodyweight" || item.Sets.All(goal => goal.Weight == null)));

    private static bool MatchesCalendar(PlannerRequest request, ProgramPlan plan)
    {
        var days = plan.Blocks[0].Days;
        return request.Mode == plan.Mode && request.StartOn == plan.StartOn && request.Unit == plan.Unit &&
            request.TimeZone == plan.TimeZone && request.CycleDays == days.Length &&
            (plan.Mode == "floating" ||
                days.All(day => day.Weekday is int weekday && request.Weekdays.Contains(weekday)));
    }

    private static bool Unique<T>(T[]? items, int max, Func<T, bool> valid) =>
        items != null && items.Length <= max && items.All(valid) && items.Distinct().Count() == items.Length;

    private static void Validate(PlannerRequest request)
    {
        if (request.Goal is not ("strength" or "hypertrophy") ||
            request.Experience is not ("new" or "regular" or "experienced") ||
            request.Frequency is < 1 or > 7 || request.Minutes is < 10 or > 180 ||
            request.CycleDays is < 1 or > 7 || request.Locale is not ("ru" or "en") ||
            !ProgramRules.ValidCalendar(request.Mode, request.StartOn, request.TimeZone, request.Unit) ||
            !Unique(request.Weekdays, 7, day => day is >= 1 and <= 7) ||
            (request.Mode == "floating"
                ? request.Weekdays.Length != 0
                : request.Weekdays.Length != request.Frequency || request.Frequency != request.CycleDays) ||
            request.GymId == Guid.Empty ||
            !Unique(request.Equipment, 8, key => key != "none" && EquipmentKeys.Contains(key)) ||
            (request.GymId.HasValue && request.Equipment.Length != 0) ||
            !Unique(request.Priorities, 3, MuscleKeys.Contains) ||
            !Unique(request.PreferredIds, 100, id => id != Guid.Empty) ||
            !Unique(request.ExcludedIds, 100, id => id != Guid.Empty) ||
            !Unique(request.ExcludedMovements, 9, MovementKeys.Contains) ||
            request.ProgramId == Guid.Empty ||
            (request.ProgramId == null ? request.BaseRevision != 0 : request.BaseRevision < 1))
            throw new EngineFault(400, "invalid_request");
        if (!Unique(request.SelectedIds, 504, id => id is { Length: > 0 and <= 80 } &&
            !string.IsNullOrWhiteSpace(id) && !id.Any(char.IsControl)) ||
            (request.ProgramId == null && request.SelectedIds.Length != 0))
            throw new EngineFault(400, "invalid_selection");
    }
}
