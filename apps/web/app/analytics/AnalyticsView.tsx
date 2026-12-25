"use client";

import { useMemo, useRef, useState } from "react";
import { ChartColumn, Dumbbell, ScanLine } from "lucide-react";
import { analyticsText } from "@enix/i18n";
import {
  sourceIndex,
  periods,
  preferredMetric,
  seriesKey,
  type AnalyticsProps,
  type Metric,
} from "./selectors";
import { Muscles, Overview } from "./Overview";
import { Strength } from "./Strength";
import "./analytics.css";

const tabs = [
  ["overview", ChartColumn],
  ["strength", Dumbbell],
  ["muscles", ScanLine],
] as const;

export type AnalysisSelection = {
  tab: (typeof tabs)[number][0];
  exercise?: string;
  metric?: Metric;
};

export function resolveSelection(
  report: AnalyticsProps["report"],
  selection: AnalysisSelection,
) {
  const series =
    report.series.find((s) => seriesKey(s) === selection.exercise) ??
    report.series.find((s) => s.points.length) ??
    report.series[0];
  const metric: Metric =
    series?.load === "bodyweight"
      ? "reps"
      : (selection.metric ?? (series ? preferredMetric(series) : "weight"));
  return { series, selectedKey: series && seriesKey(series), metric };
}

type Picker = readonly [AnalysisSelection, (next: AnalysisSelection) => void];
export function AnalyticsView({
  report,
  profile,
  onSource,
  picker,
}: AnalyticsProps & { picker?: Picker }) {
  const own = useState<AnalysisSelection>({ tab: "overview" });
  const [selection, set] = picker ?? own;
  const strength = useRef<HTMLButtonElement>(null);
  const index = useMemo(
    () => ({
      current: sourceIndex(report.current.workouts),
      previous: sourceIndex(report.previous?.workouts ?? []),
    }),
    [report],
  );
  if (report.userId !== profile.id) return null;
  const { tab } = selection;
  const { series, selectedKey, metric } = resolveSelection(report, selection);
  const lang = profile.locale,
    t = analyticsText[lang];
  const ctx = { report, lang, index, onSource };
  const pick = (key: string) => set({ tab, exercise: key, metric: "weight" });
  const choose = (metric: Metric) =>
    set({ tab, exercise: selectedKey, metric });
  function showStrength() {
    set({ tab: "strength", exercise: selectedKey, metric });
    strength.current?.focus({ preventScroll: true });
    strength.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  return (
    <div
      data-analytics-view={tab}
      className="stats-view"
      data-comparison={!!report.previous}
    >
      <div className="stats-tabs" role="group" aria-label={t.views}>
        {tabs.map(([key, Icon]) => (
          <button
            type="button"
            ref={key === "strength" ? strength : undefined}
            key={key}
            aria-pressed={tab === key}
            data-analytics-tab={key}
            onClick={() => set({ ...selection, tab: key })}
          >
            <Icon size={17} aria-hidden />
            {t[key]}
          </button>
        ))}
      </div>
      {periods.map(
        (k) =>
          report[k]?.sessions === 0 && (
            <p key={k} className="stats-sub" data-analytics-empty={k}>
              {t[k]} · {t.empty}
            </p>
          ),
      )}
      {tab === "overview" ? (
        <Overview
          {...{ ctx, series, metric, showStrength }}
          pick={(key) => set({ tab: "overview", exercise: key })}
        />
      ) : tab === "strength" ? (
        <Strength {...{ ctx, metric, choose, pick, selectedKey }} />
      ) : (
        <Muscles ctx={ctx} />
      )}
    </div>
  );
}
