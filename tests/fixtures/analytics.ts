import type {
  ProgressPeriod,
  AnalyticsReport,
  StrengthPoint,
  ActivitySession,
} from "@enix/api-client";
const id = () => crypto.randomUUID();
export function emptyReport(userId: string, url: string): AnalyticsReport {
  const query = new URL(url).searchParams;
  const period = (from: string, to: string): ProgressPeriod => ({
    from: query.get(from)!,
    to: query.get(to)!,
    sessions: 0,
    days: 0,
    durationMs: 0,
    workSets: 0,
    warmupSets: 0,
    recovery: null,
    recoveryCount: 0,
    activity: [],
    workouts: [],
    volumes: [],
    muscles: [],
    effort: [],
  });
  return {
    userId,
    ruleVersion: "ENIX-STATS-01",
    current: period("from", "to"),
    previous: period("compareFrom", "compareTo"),
    series: [],
  };
}
// Layout fixtures only. The real calculation and edit path run in analytics.spec.ts.
export function exampleReport(
  userId: string,
  url: string,
  lang: "en" | "ru",
  previousOnly = false,
) {
  const report = emptyReport(userId, url);
  const setId = id(),
    entryId = id();
  function populate(data: ProgressPeriod, unit: "kg" | "lb", reps: number[]) {
    const points: StrengthPoint[] = [];
    const weight = unit === "kg" ? 50 : 110;
    for (const [i, n] of reps.entries()) {
      const date = new Date(Date.parse(data.from) + 86400000 * i * 2)
        .toISOString()
        .slice(0, 10);
      const sessionId = id(),
        recovery = 4 - i;
      const title =
        lang === "ru"
          ? "Силовая тренировка верхней части тела · Жим штанги лёжа"
          : "Strength training session · Barbell bench press and upper body";
      const workout: ActivitySession = {
        sessionId,
        title,
        revision: 4,
        date,
        durationMs: (35 + i * 4) * 60000,
        workSets: 1,
        warmupSets: 1,
        recovery,
        deload: false,
      };
      data.workouts.push(workout);
      const { durationMs, warmupSets, workSets } = workout;
      data.activity.push({
        date,
        sessions: 1,
        durationMs,
        workSets,
        warmupSets,
      });
      data.durationMs += durationMs;
      points.push({
        sessionId,
        date,
        revision: 4,
        weight,
        reps: n,
        recovery,
        deload: false,
        setId,
        entryId,
        estimate: Math.round((weight * 360) / (37 - n)) / 10,
      });
    }
    const sessionIds = points.map((p) => p.sessionId);
    const count = points.length,
      total = reps.reduce((a, b) => a + b, 0);
    data.days =
      data.sessions =
      data.recoveryCount =
      data.workSets =
      data.warmupSets =
        count;
    data.recovery = 4 - (count - 1) / 2;
    data.volumes.push({
      load: "total",
      unit,
      work: weight * total,
      warmup: count * weight * 5,
      workSets: count,
      warmupSets: count,
      reps: total,
      durationSeconds: 0,
      distanceMeters: 0,
      sessionIds,
    });
    data.effort.push(
      { scale: "rir", value: 0, count, sessionIds },
      { scale: "rpe", value: 10, count, sessionIds },
    );
    for (const muscle of ["chest", "triceps", "shoulders"])
      data.muscles.push({
        muscle,
        direct: muscle === "chest" ? count : 0,
        indirect: muscle === "chest" ? 0 : count,
        sessions: count,
        sessionIds,
      });
    const primary = unit === "kg";
    report.series.push({
      exerciseId: "00000000-0000-0000-0000-000000000005",
      version: 1,
      ru: "Жим штанги лёжа",
      en: "Barbell bench press",
      load: "total",
      side: "both",
      equipment: ["barbell", "bench"],
      unit,
      points: primary ? points : [],
      previous: primary ? [] : points,
      observation: primary ? "decline" : "insufficient",
      ...(primary ? { recoveryObservation: "bothDeclined" as const } : {}),
      records: (["weight", "reps", "estimate"] as const).map((metric) => ({
        metric,
        source: points[0]!,
      })),
    });
  }
  if (!previousOnly) populate(report.current, "kg", [9, 8, 7]);
  populate(report.previous!, "lb", [8, 7]);
  return report;
}
