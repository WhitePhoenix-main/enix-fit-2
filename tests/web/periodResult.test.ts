import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { exampleReport } from "../fixtures/analytics";
import {
  PeriodResult,
  headline,
} from "../../apps/web/app/analytics/PeriodResult";
import {
  seriesOptions,
  preferredMetric,
} from "../../apps/web/app/analytics/selectors";

const url =
  "https://example.invalid/?from=2024-02-26&to=2024-03-03&compareFrom=2024-02-19&compareTo=2024-02-25";
const data = exampleReport("owner", url, "ru");
const report = data.current;
const bench = data.series[0]!;
const render = (period = report) =>
  renderToStaticMarkup(createElement(PeriodResult, { period, lang: "ru" }));

test("headline counts both ends of a civil range including leap day, not the number of active dates", () => {
  expect(headline({ ...report, days: 2 }, "ru")).toBe("3 тренировки за 7 дней");
  expect(headline({ ...report, days: 2 }, "en")).toBe("3 workouts in 7 days");
  expect(render()).toContain("1 ч 57 мин");
  expect(headline({ ...report, to: report.from, sessions: 1 }, "en")).toBe(
    "1 workout in 1 day",
  );
});

test.each([
  [0, 1, "0 тренировок за 1 день"],
  [1, 3, "1 тренировка за 3 дня"],
  [11, 14, "11 тренировок за 14 дней"],
  [22, 21, "22 тренировки за 21 день"],
  [101, 112, "101 тренировка за 112 дней"],
  [114, 366, "114 тренировок за 366 дней"],
] as const)("inflects %i workouts across %i days", (sessions, len, text) => {
  const to = new Date(Date.parse("2024-01-01") + (len - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  expect(headline({ ...report, sessions, from: "2024-01-01", to }, "ru")).toBe(
    text,
  );
});

test("unknown duration, a real zero and missing work are distinct", () => {
  const workouts = report.workouts.map((w) => ({
    ...w,
    durationMs: 0,
    durationUnknown: true,
  }));
  const unknown = { ...report, durationMs: 0, workSets: 0, workouts };
  const text = render(unknown);
  expect(text).toMatch(/data-report-time="true">—</);
  expect(text).toMatch(/data-report-work="true">0</);
  expect(render({ ...unknown, sessions: 0, workouts: [] })).toMatch(
    /data-report-work="true">—</,
  );
  const known = render({
    ...unknown,
    workouts: workouts.map((w) => ({ ...w, durationUnknown: false })),
  });
  expect(known).toMatch(/data-report-time="true">0 с</);
  const partial = render({
    ...unknown,
    workouts: workouts.map((w, i) => ({ ...w, durationUnknown: i !== 0 })),
  });
  expect(partial).toContain("1 из 3");
  expect(partial).toMatch(/data-report-time="true">0 с</);
});

test("pick a descriptive initial metric without merging sides, equipment, loads or units", () => {
  expect(preferredMetric(bench)).toBe("reps");
  expect(preferredMetric({ ...bench, load: "bodyweight", points: [] })).toBe(
    "reps",
  );
  expect(
    preferredMetric({
      ...bench,
      points: bench.points.map((p, i) => ({ ...p, weight: 50 + i })),
    }),
  ).toBe("weight");
  expect(
    preferredMetric({
      ...bench,
      points: bench.points.map((p) => ({ ...p, weight: 0, reps: 9 })),
    }),
  ).toBe("weight");
  expect(
    preferredMetric({
      ...bench,
      points: bench.points.map((p) => ({ ...p, weight: null })),
    }),
  ).toBe("reps");
  const pair = seriesOptions(
    [bench, { ...bench, side: "left" }, data.series[1]!],
    "en",
  );
  expect(pair[0]).toContain("Both sides");
  expect(pair[1]).toContain("Left side");
  expect(pair[2]).toBe("Barbell bench press · lb");
});
