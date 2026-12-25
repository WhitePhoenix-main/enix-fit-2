import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, expect } from "vitest";
import type {
  AnalyticsReport,
  Profile,
  StrengthPoint,
  StrengthSeries,
  ProgressPeriod,
  ActivitySession,
} from "@enix/api-client";
import {
  AnalyticsView,
  resolveSelection,
} from "../../apps/web/app/analytics/AnalyticsView";
import { Muscles } from "../../apps/web/app/analytics/Overview";
import { Strength } from "../../apps/web/app/analytics/Strength";
import {
  amount,
  chartScale,
  compare,
  dailyPeaks,
  day,
  elapsed,
  recentFacts,
  selectSources,
  seriesKey,
  seriesLabel,
  sourceIndex,
  volumeKey,
} from "../../apps/web/app/analytics/selectors";
import { analyticsText } from "../../packages/i18n/analytics";

const userId = crypto.randomUUID();
const profile: Profile = {
  id: userId,
  displayName: "",
  email: "",
  theme: "dark",
  locale: "ru",
  unit: "lb",
  onboarded: true,
  timeZone: "America/Los_Angeles",
};
const workout: ActivitySession = {
  sessionId: crypto.randomUUID(),
  date: "2026-03-01",
  revision: 7,
  title: "A",
  durationMs: 62_000,
  workSets: 2,
  warmupSets: 1,
  recovery: null,
  deload: false,
};
const sessionIds = [workout.sessionId];
const empty: ProgressPeriod = {
  from: "2026-02-01",
  to: "2026-02-28",
  sessions: 0,
  days: 0,
  durationMs: 0,
  workSets: 0,
  warmupSets: 0,
  recovery: null,
  recoveryCount: 0,
  workouts: [],
  effort: [],
  volumes: [],
  activity: [],
  muscles: [],
};
const filled: ProgressPeriod = {
  ...empty,
  from: "2026-03-01",
  to: "2026-03-31",
  sessions: 1,
  days: 1,
  durationMs: 62000,
  workSets: 2,
  warmupSets: 1,
  workouts: [workout],
  activity: [
    {
      date: workout.date,
      sessions: 1,
      workSets: 2,
      warmupSets: 1,
      durationMs: 62000,
    },
  ],
  effort: [
    { scale: "rir", count: 1, value: 0, sessionIds },
    { scale: "rpe", count: 2, value: 8.5, sessionIds },
  ],
  volumes: [
    {
      load: "total",
      unit: "kg",
      work: 750,
      warmup: 100,
      workSets: 2,
      warmupSets: 1,
      reps: 15,
      durationSeconds: 0,
      distanceMeters: 0,
      sessionIds,
    },
  ],
  muscles: [
    { muscle: "chest", direct: 2, indirect: 0, sessions: 1, sessionIds },
    { muscle: "triceps", direct: 0, indirect: 2, sessions: 1, sessionIds },
  ],
};

function point(changes: Partial<StrengthPoint> = {}): StrengthPoint {
  return {
    sessionId: workout.sessionId,
    date: workout.date,
    revision: 7,
    weight: 50,
    reps: 8,
    recovery: null,
    deload: false,
    estimate: 62.1,
    entryId: crypto.randomUUID(),
    setId: crypto.randomUUID(),
    ...changes,
  };
}
const source = point();
const series: StrengthSeries = {
  exerciseId: "00000004-0000-4000-8000-000000000005",
  version: 1,
  ru: "Жим штанги лёжа",
  en: "Bench press",
  load: "total",
  side: "both",
  unit: "kg",
  equipment: ["barbell", "bench"],
  points: [source, point({ estimate: null, reps: 7 })],
  previous: [],
  records: [
    { metric: "weight", source },
    { metric: "estimate", source },
    { metric: "reps", source },
  ],
  observation: "insufficient",
};
const report: AnalyticsReport = {
  current: filled,
  previous: empty,
  userId,
  ruleVersion: "ENIX-STATS-02",
  series: [series],
};
const onSource = () => {};
function overview(data = report) {
  return renderToStaticMarkup(
    createElement(AnalyticsView, { profile, report: data, onSource }),
  );
}
function context(lang: "en" | "ru", data = report) {
  return {
    metric: "weight" as const,
    choose: () => {},
    pick: () => {},
    ctx: {
      lang,
      onSource,
      report: data,
      index: {
        current: sourceIndex(data.current.workouts),
        previous: sourceIndex(data.previous?.workouts ?? []),
      },
    },
  };
}

test("civil dates use the session day without a profile or browser offset", () => {
  expect(day("2024-02-29", "en")).toBe("Feb 29, 2024");
  expect(day(workout.date, "ru")).toMatch(/^1 мар/);
});
test("display keeps units and distinguishes absence from zero", () => {
  expect(amount(50.125, "kg", "ru")).toBe("50,125 кг");
  expect(amount(0, "lb", "en")).toBe("0 lb");
  expect(amount(null, "kg", "en")).toBe("—");
  expect(amount(15, "none", "en")).toBe("15");
  expect(elapsed(0, "ru")).toBe("0 с");
  expect(elapsed(501, "en")).toBe("<1 s");
  expect(elapsed(25 * 3600000 + 61000, "en")).toBe("25 h 1 min 1 s");
});
test("join does not drop comparison-only rows or falsely combine different loads", () => {
  const a = { load: "total", unit: "kg" },
    b = { ...a, load: "perDumbbell" },
    c = { ...a, unit: "lb" };
  expect(compare([a, b], [b, c], volumeKey)).toEqual([
    { key: "total/kg", current: a },
    { key: "perDumbbell/kg", current: b, previous: b },
    { key: "total/lb", previous: c },
  ]);
});
test("drill-down resolves unique session revisions only in the supplied period", () => {
  const newer = {
    ...workout,
    sessionId: crypto.randomUUID(),
    date: "2026-03-02",
    revision: 8,
  };
  const index = sourceIndex([workout, newer]);
  expect(
    selectSources(index, [
      ...sessionIds,
      "missing",
      ...sessionIds,
      newer.sessionId,
    ]),
  ).toEqual([newer, workout]);
  expect(selectSources(index, [])).toEqual([]);
});
test("series identify independent exercise versions, equipment, sides and unit conventions", () => {
  const other = [
    { version: 2 },
    { equipment: ["barbell"] },
    { load: "added" },
    { side: "right" },
    { unit: "lb" },
    { exerciseId: crypto.randomUUID() },
  ];
  for (const patch of other)
    expect(seriesKey({ ...series, ...patch })).not.toBe(seriesKey(series));
  const body = { ...series, load: "bodyweight" };
  expect(seriesLabel(body, "ru")).not.toBe(
    seriesLabel({ ...body, unit: "lb" }, "ru"),
  );
});
test("a refreshed report resolves the selected exercise by variant instead of position", () => {
  const view = {
    tab: "strength",
    exercise: seriesKey(series),
    metric: "estimate",
  } as const;
  const other = { ...series, unit: "lb" };
  const changed = { ...series, points: [point({ weight: 55 })] };
  const chosen = resolveSelection(
    { ...report, series: [other, changed] },
    view,
  );
  expect(chosen.series).toBe(changed);
  expect(chosen.selectedKey).toBe(view.exercise);
  expect(chosen.metric).toBe("estimate");
  const body = { ...series, load: "bodyweight" };
  expect(resolveSelection({ ...report, series: [body] }, view)).toEqual({
    series: body,
    selectedKey: seriesKey(body),
    metric: "reps",
  });
  expect(
    resolveSelection({ ...report, series: [] }, view).series,
  ).toBeUndefined();
});
test("the chart uses one scale for both periods, preserving missing and zero measurements", () => {
  const a = [{ date: workout.date, value: 0 }],
    b = [{ date: "2026-02-01", value: 12.5 }];
  expect(chartScale({ current: a, previous: b })).toEqual({
    current: 0,
    previous: 12.5,
    ceiling: 12.5,
    decimal: true,
  });
  expect(chartScale({ current: b, previous: a }).ceiling).toBe(12.5);
  expect(chartScale({ current: [], previous: a })).toEqual({
    current: null,
    previous: 0,
    ceiling: 1,
    decimal: false,
  });
});
test("daily highs omit gaps and nulls, preserve zero, and order by civil date", () => {
  const rows = [
    point({ date: "2026-03-04", reps: 1, weight: 60, estimate: null }),
    point({ date: "2026-03-02", weight: 0, reps: 3, estimate: null }),
    source,
    point({ weight: 55, reps: 5, estimate: null }),
  ];
  expect(dailyPeaks(rows, "estimate")).toEqual([
    { date: workout.date, value: 62.1 },
  ]);
  expect(dailyPeaks(rows, "reps").map((r) => r.value)).toEqual([8, 3, 1]);
  expect(dailyPeaks(rows, "weight").map((r) => r.value)).toEqual([55, 0, 60]);
  expect(dailyPeaks([point({ weight: null })], "weight")).toEqual([]);
});
test("recent facts use the last three sessions in server order without merging same-day workouts", () => {
  const second = point({ sessionId: "second", recovery: 3 });
  const rows = recentFacts([
    point({ sessionId: "old" }),
    source,
    point({ reps: 6, weight: 52.5 }),
    second,
    point({ sessionId: "last", date: "2026-02-28", deload: true }),
  ]);
  expect(rows.map((r) => r.first.sessionId)).toEqual([
    source.sessionId,
    "second",
    "last",
  ]);
  expect(rows[0]).toMatchObject({
    weights: [50, 52.5],
    count: 2,
    reps: 14,
    first: { recovery: null },
  });
  expect(rows[1]?.first.recovery).toBe(3);
  expect(rows[2]?.first.deload).toBe(true);
});
test("the full name of a long exercise remains readable outside the native picker", () => {
  const long = {
    ...series,
    ru: "Тяга гантелей в наклоне с нейтральным хватом · индивидуальный вариант",
  };
  const html = renderToStaticMarkup(
    createElement(Strength, context("ru", { ...report, series: [long] })),
  );
  expect(html.replace(/<select[^]*?<\/select>/g, "")).toContain(long.ru);
});

test("mismatched report is never rendered", () => {
  expect(overview({ ...report, userId: crypto.randomUUID() })).toBe("");
});
test("one empty period preserves prior values and avoids invented deltas", () => {
  const text = overview({ ...report, current: empty, previous: filled });
  expect(text).toContain('data-analytics-empty="current"');
  expect(text).toContain('data-analytics-period="previous"');
  expect(text).not.toContain("data-analytics-chart");
  expect(text).toContain("750 кг");
  expect(text).toContain("100 кг");
  expect(text).not.toContain("lb");
  expect(text.replace(/<[^>]+>/g, "")).not.toMatch(/NaN|Infinity|%/);
});
test("after a revision the volume comes entirely from the replacement report", () => {
  const changed = {
    ...filled,
    volumes: filled.volumes.map((r) => ({ ...r, work: 800 })),
  };
  const text = overview({ ...report, current: changed });
  expect(text).toContain("800 кг");
  expect(text).not.toContain("750 кг");
});
test("RIR 0 and RPE 8.5 are separate source groups and missing recovery is unknown", () => {
  const html = overview();
  expect(html).toContain('data-analytics-effort="rir"');
  expect(html).toContain('data-analytics-effort="rpe"');
  expect(html.match(/data-analytics-sources="effort"/g)).toHaveLength(2);
  expect(html).toContain("8,5");
  expect(html).toMatch(/data-analytics-stat="recovery"[^]*?<td>—<\/td>/);
});
for (const lang of ["ru", "en"] as const) {
  const t = analyticsText[lang];
  test(
    lang + " E04-1 uses the server finding and links the same three workouts",
    () => {
      const points = [0, 1, 2].map((i) =>
        point({ reps: 9 - i, recovery: 4 - i, sessionId: crypto.randomUUID() }),
      );
      for (const code of [
        "bothDeclined",
        "notBothDeclined",
        "incomplete",
      ] as const) {
        const last =
          code === "bothDeclined" ? 2 : code === "incomplete" ? null : 3;
        const row: StrengthSeries = {
          ...series,
          observation: "decline",
          recoveryObservation: code,
          points: [points[0]!, points[1]!, { ...points[2]!, recovery: last }],
        };
        const html = renderToStaticMarkup(
          createElement(Strength, context(lang, { ...report, series: [row] })),
        );
        expect(html).toContain('data-analytics-recovery="' + code + '"');
        expect(html).toContain(t.recoveryObservation[code]);
        expect(html).toContain("E04-1");
        expect(html).toContain(t.trendNote);
        for (const p of points)
          expect(html).toContain('data-analytics-source="' + p.sessionId + '"');
      }
    },
  );
  test(
    lang +
      " E04-1 requires a comparison, a comparable triple and a server code",
    () => {
      const row: StrengthSeries = {
        ...series,
        observation: "decline",
        recoveryObservation: "bothDeclined",
        points: [0, 1, 2].map((i) =>
          point({
            reps: 9 - i,
            recovery: 4 - i,
            sessionId: crypto.randomUUID(),
          }),
        ),
      };
      const show = (entry: StrengthSeries, data = report) =>
        renderToStaticMarkup(
          createElement(Strength, context(lang, { ...data, series: [entry] })),
        );
      const legacy = { ...row };
      delete legacy.recoveryObservation;
      expect(show(legacy)).toContain(t.observation.decline);
      expect(show(legacy)).not.toContain("E04-1");
      for (const observation of [
        "disabled",
        "changed",
        "insufficient",
      ] as const)
        expect(show({ ...row, observation })).not.toContain("E04-1");
      expect(show({ ...row, points: row.points.slice(1) })).not.toContain(
        "E04-1",
      );
      expect(show(row, { ...report, previous: null })).not.toContain("E04-1");
    },
  );
  test(
    lang +
      " strength separates estimated and measured records and shows the calculation source",
    () => {
      const html = renderToStaticMarkup(createElement(Strength, context(lang)));
      expect(html).toContain(t.methodNote);
      expect(html).toContain(t.limits);
      expect(html).toContain(t.observation.insufficient);
      for (const kind of ["estimate", "weight", "reps"])
        expect(html).toContain('data-analytics-record="' + kind + '"');
      expect(html).toContain('data-set="' + source.setId + '"');
      expect(html).toContain(lang === "ru" ? "62,1 кг" : "62.1 kg");
    },
  );
  test(
    lang + " missing series and absent estimates do not produce fake values",
    () => {
      const noSeries = renderToStaticMarkup(
        createElement(Strength, context(lang, { ...report, series: [] })),
      );
      expect(noSeries).toContain(t.noSeries);
      const assisted = {
        ...series,
        load: "assisted",
        records: [],
        points: [point({ estimate: null })],
      };
      const text = renderToStaticMarkup(
        createElement(
          Strength,
          context(lang, { ...report, series: [assisted] }),
        ),
      );
      expect(text).toContain(t.assisted);
      expect(text).toContain(t.noEstimate);
      expect(text).not.toContain("data-analytics-record=");
    },
  );
  test(
    lang +
      " direct and indirect work stay separate and comparison-only muscles remain visible",
    () => {
      const html = renderToStaticMarkup(
        createElement(
          Muscles,
          context(lang, { ...report, current: empty, previous: filled }),
        ),
      );
      expect(html).toContain(t.direct);
      expect(html).toContain(t.indirect);
      expect(html).toContain('data-analytics-muscle="triceps"');
      expect(html.match(/data-analytics-sources="muscle"/g)).toHaveLength(2);
    },
  );
}
