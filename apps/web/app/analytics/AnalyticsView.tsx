"use client";

import { useMemo, useState } from "react";
import { ChartColumn, Dumbbell, ScanLine } from "lucide-react";
import { analyticsText } from "@enix/i18n";
import { sourceIndex, periods, type AnalyticsProps } from "./selectors";
import { Muscles, Overview } from "./Overview";
import { Strength } from "./Strength";
import "./analytics.css";

const tabs = [
  ["overview", ChartColumn],
  ["strength", Dumbbell],
  ["muscles", ScanLine],
] as const;

export function AnalyticsView({ report, profile, onSource }: AnalyticsProps) {
  const [tab, select] = useState<(typeof tabs)[number][0]>("overview");
  const index = useMemo(
    () => ({
      current: sourceIndex(report.current.workouts),
      previous: sourceIndex(report.previous?.workouts ?? []),
    }),
    [report],
  );
  if (report.userId !== profile.id) return null;
  const lang = profile.locale,
    t = analyticsText[lang];
  const ctx = { report, lang, index, onSource };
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
            key={key}
            aria-pressed={tab === key}
            data-analytics-tab={key}
            onClick={() => select(key)}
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
        <Overview ctx={ctx} />
      ) : tab === "strength" ? (
        <Strength ctx={ctx} />
      ) : (
        <Muscles ctx={ctx} />
      )}
    </div>
  );
}
