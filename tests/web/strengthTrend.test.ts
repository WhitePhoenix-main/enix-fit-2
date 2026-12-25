import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { AnalyticsReport } from "@enix/api-client";
import { analyticsText, strengthText } from "@enix/i18n";
import { Strength } from "../../apps/web/app/analytics/Strength";
import {
  dailyPeaks,
  seriesKey,
  sourceIndex,
  type Metric,
} from "../../apps/web/app/analytics/selectors";
import {
  strengthTrend,
  strengthValue,
} from "../../apps/web/app/analytics/strengthTrend";
import { exampleReport } from "../fixtures/analytics";

function sample() {
  return exampleReport(
    "test",
    "https://example.test/?from=2026-12-20&to=2026-12-26&compareFrom=2026-12-13&compareTo=2026-12-19",
    "ru",
  );
}
function render(
  report: AnalyticsReport,
  metric: Metric = "weight",
  lang: "ru" | "en" = "ru",
  selectedKey?: string,
) {
  const props = {
    metric,
    selectedKey,
    choose: () => {},
    pick: () => {},
    ctx: {
      lang,
      report,
      onSource: () => {},
      index: {
        current: sourceIndex(report.current.workouts),
        previous: sourceIndex(report.previous?.workouts ?? []),
      },
    },
  };
  return renderToStaticMarkup(createElement(Strength, props));
}

it("shows the first and last days of the selected metric, even when the period peak is in the middle", () => {
  const report = sample();
  const points = report.series[0]!.points;
  points[0]!.weight = 0;
  points[1]!.weight = 78;
  points[2]!.weight = 52.125;
  const html = render(report);
  expect(html).toContain('data-strength-trend="current"');
  expect(html).toMatch(
    /data-strength-point="first"[^]*?2026-12-20[^]*?<dd>0 кг<\/dd>/,
  );
  expect(html).toMatch(
    /data-strength-point="last"[^]*?2026-12-24[^]*?<dd>52,125 кг<\/dd>/,
  );
  expect(html).toContain("<dd>+52,125 кг</dd>");
  expect(html).not.toContain('class="stats-peak"');
});

it("uses the highest valid reading per local day and keeps the original precision", () => {
  const series = sample().series[0]!;
  const point = series.points[0]!;
  const values = [
    { ...point, date: "2026-12-24", weight: 50.1234 },
    { ...point, date: "2026-12-20", weight: null },
    { ...point, date: "2026-12-22", weight: 56.5432 },
    { ...point, date: "2026-12-22", weight: 51.25 },
    { ...point, date: "2026-12-25", weight: null },
  ];
  const snapshot = structuredClone(values);
  const trend = strengthTrend(dailyPeaks(values, "weight"));
  expect(trend?.first).toEqual({ date: "2026-12-22", value: 56.5432 });
  expect(trend?.last).toEqual({ date: "2026-12-24", value: 50.1234 });
  expect(trend?.change).toBeCloseTo(-6.4198, 8);
  expect(values).toEqual(snapshot);
});

it("uses no change or direction for multiple sets on one day and never turns null into zero", () => {
  const report = sample();
  const series = report.series[0]!;
  for (const point of series.points) point.estimate = null;
  const empty = render(report, "estimate");
  expect(empty).not.toContain("data-strength-trend");
  expect(empty).toContain(analyticsText.ru.noEstimate);
  series.points[0]!.estimate = 45;
  series.points[1]!.estimate = 50;
  series.points[1]!.date = series.points[0]!.date;
  const one = render(report, "estimate");
  expect(one).toContain('data-strength-point="single"');
  expect(one).toContain("<dd>50 кг</dd>");
  expect(one).toContain(strengthText.ru.singleDay);
  expect(one).not.toContain("data-strength-change");
});

it("selects the exact variant, keeps comparisons separate and never converts logged pounds", () => {
  const report = sample();
  const pounds = report.series[1]!;
  const key = seriesKey(pounds);
  expect(key).not.toBe(seriesKey(report.series[0]!));
  const missing = render(report, "weight", "en", key);
  expect(missing).toContain(analyticsText.en.noValues);
  expect(missing).not.toContain("data-strength-trend");
  expect(strengthTrend(dailyPeaks(pounds.previous, "reps"))?.change).toBe(-1);
  pounds.points = report.series[0]!.points.map((point, index) => ({
    ...point,
    weight: 110 - index * 2.5,
  }));
  const html = render(report, "weight", "en", key);
  expect(html).toContain("<dd>110 lb</dd>");
  expect(html).toContain("<dd>105 lb</dd>");
  expect(html).toContain("<dd>−5 lb</dd>");
  expect(html).not.toContain("<dd>50 kg</dd>");
});

it("labels both years and shows a flat zero series as real readings", () => {
  const report = sample();
  report.previous = null;
  const series = report.series[0]!;
  series.points = series.points.slice(0, 2);
  series.points[0]!.date = "2025-12-31";
  series.points[1]!.date = "2026-01-01";
  for (const point of series.points) point.weight = 0;
  const html = render(report, "weight", "en");
  expect(html).toContain("Dec 31, 2025");
  expect(html).toContain("Jan 1, 2026");
  expect(html.match(/<dd>0 kg<\/dd>/g)).toHaveLength(3);
  expect(html).not.toContain("data-analytics-period");
});

it.each(["ru", "en"] as const)(
  "%s labels bodyweight in reps, counterweight as assistance and the estimated maximum separately",
  (lang) => {
    const report = sample();
    const series = report.series[0]!;
    series.load = "bodyweight";
    series.records = series.records.filter((r) => r.metric === "reps");
    for (const point of series.points) {
      point.weight = null;
      point.estimate = null;
    }
    const body = render(report, "weight", lang);
    expect(body).toContain(analyticsText[lang].recordBody);
    expect(body).toContain(
      lang === "ru" ? "<dd>−2 повт.</dd>" : "<dd>−2 reps</dd>",
    );
    expect(body).not.toContain("data-analytics-metric");
    series.load = "assisted";
    for (const point of series.points) point.weight = 15;
    const assisted = render(report, "weight", lang);
    expect(assisted).toContain(analyticsText[lang].assisted);
    expect(assisted).toContain(
      strengthText[lang].assistedAt(lang === "ru" ? "15 кг" : "15 kg"),
    );
    const estimate = render(sample(), "estimate", lang);
    expect(estimate).toContain(
      lang === "ru" ? "<dd>−4,3 кг</dd>" : "<dd>−4.3 kg</dd>",
    );
  },
);

it("keeps individual record sources and revision numbers even for two sets at the same weight", () => {
  const report = sample();
  const series = report.series[0]!;
  series.records[1]!.source = {
    ...series.points[1]!,
    revision: 8,
    setId: crypto.randomUUID(),
  };
  const html = render(report);
  const records = [
    ...html.matchAll(/<button[^>]*data-analytics-record=[^>]+>/g),
  ].map((match) => match[0]);
  expect(records).toHaveLength(3);
  for (const { metric, source } of series.records) {
    const row = records.find((r) =>
      r.includes(`data-analytics-record="${metric}"`),
    );
    expect(row).toContain(`data-analytics-source="${source.sessionId}"`);
    expect(row).toContain(`data-set="${source.setId}"`);
    expect(row).toContain(`data-revision="${source.revision}"`);
  }
});

it("formats change without a signed zero or a spurious plural", () => {
  expect(strengthValue(-0.00001, "weight", "kg", "ru", true)).toBe("0 кг");
  expect(strengthValue(1, "reps", "kg", "en", true)).toBe("+1 rep");
  expect(strengthValue(-1, "reps", "kg", "en", true)).toBe("−1 rep");
});
