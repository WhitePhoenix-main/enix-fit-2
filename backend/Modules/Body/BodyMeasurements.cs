using Microsoft.EntityFrameworkCore;

namespace EnixFit.Body;

internal static class BodyMeasurements
{
    public static async Task ApplyAsync(Guid owner, BodyStore db, BodyCommand input, CancellationToken token)
    {
        var metrics = db.Metrics.Where(row => row.OwnerId == owner);
        if (input.Action == "addMetric")
        {
            var name = input.Name!.Trim();
            var normalized = name.ToUpperInvariant();
            if (await metrics.AnyAsync(row => row.NormalizedName == normalized, token))
                throw new BodyFault(409, "duplicate_metric");
            if (await metrics.CountAsync(row => row.Name != null, token) >= 50)
                throw new BodyFault(409, "metric_limit");
            db.Metrics.Add(new BodyMetricRow
            {
                OwnerId = owner,
                Key = Guid.NewGuid().ToString("D"),
                Name = name,
                NormalizedName = normalized
            });
            return;
        }
        if (input.Metric != null && !await metrics.AnyAsync(row => row.Key == input.Metric, token))
            throw new BodyFault(404, "not_found");
        if (input.Action is "setGoal" or "clearGoal")
        {
            var goal = await db.Goals.SingleOrDefaultAsync(row => row.OwnerId == owner && row.Metric == input.Metric,
                token);
            if (input.Action == "clearGoal")
            {
                db.Goals.Remove(goal ?? throw new BodyFault(404, "not_found"));
                return;
            }
            if (goal == null)
            {
                goal = new BodyGoalRow { OwnerId = owner, Metric = input.Metric!, Unit = input.Unit! };
                db.Goals.Add(goal);
            }
            goal.Value = input.Value!.Value;
            goal.Unit = input.Unit!;
            return;
        }
        var entries = db.Entries.Where(row => row.OwnerId == owner);
        BodyEntryRow entry;
        if (input.Id is Guid id)
        {
            entry = await entries.SingleOrDefaultAsync(row => row.Id == id, token)
                ?? throw new BodyFault(404, "not_found");
            if (input.Action == "removeEntry")
            {
                db.Entries.Remove(entry);
                return;
            }
            if (input.Metric != entry.Metric) throw new BodyFault(400, "invalid_request");
        }
        else
        {
            entry = new BodyEntryRow
            {
                OwnerId = owner,
                Id = Guid.NewGuid(),
                Metric = input.Metric!,
                Unit = input.Unit!
            };
            db.Entries.Add(entry);
        }
        if (await entries.AnyAsync(row =>
            row.Metric == input.Metric && row.Date == input.Date && row.Id != entry.Id, token))
            throw new BodyFault(409, "duplicate_day");
        entry.Date = input.Date!.Value;
        entry.Value = input.Value!.Value;
        entry.Unit = input.Unit!;
    }
}
