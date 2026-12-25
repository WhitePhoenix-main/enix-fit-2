import { useId } from "react";
import type { StrengthSeries } from "@enix/api-client";
import { ArrowRight } from "lucide-react";
import { analyticsText, strengthText } from "@enix/i18n";
import { Panel } from "@enix/ui";
import { Chart, type View } from "./Panels";
import {
  amount,
  dailyPeaks,
  day,
  seriesDetails,
  seriesOptions,
  seriesKey,
  type Metric,
  unitName,
} from "./selectors";
import { strengthTrend, strengthValue } from "./strengthTrend";

export type ExerciseChoice = {
  series?: StrengthSeries;
  pick: (key: string) => void;
  metric: Metric;
  showStrength: () => void;
};

export function ExercisePreview({
  ctx,
  series,
  pick,
  metric,
  showStrength,
}: View & ExerciseChoice) {
  const { report, lang } = ctx;
  const id = useId();
  if (!series || !report.current.sessions) return null;
  const t = analyticsText[lang],
    s = strengthText[lang];
  const options = seriesOptions(report.series, lang);
  const values = dailyPeaks(series.points, metric);
  const trend = strengthTrend(values);
  const format = (n: number) => strengthValue(n, metric, series.unit, lang);
  const unit = metric === "reps" ? s.reps : unitName(series.unit, lang);
  const [load, , side] = seriesDetails(series, lang);
  const weights = new Set(series.points.map((p) => p.weight));
  const firstWeight = series.points[0]?.weight;
  const fixed =
    weights.size === 1 && firstWeight != null
      ? amount(firstWeight, series.unit, lang)
      : null;
  const label =
    metric === "reps" && fixed
      ? (series.load === "assisted" ? s.assistedAt : s.repsAt)(fixed)
      : metric === "weight" && series.load === "assisted"
        ? t.assisted
        : t[metric];
  const context = [
    metric === "weight" && series.load !== "assisted" ? load : label,
    metric === "reps" && series.load === "perDumbbell" && load,
    series.side !== "both" && side,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Panel className="stats-stack overview-movement" data-overview-exercise>
      <div className="movement-picker">
        <label htmlFor={id}>{t.exercise}</label>
        <button onClick={showStrength} type="button" data-open-strength>
          {t.exerciseHistory}
          <ArrowRight size={17} aria-hidden />
        </button>
        <select
          id={id}
          data-overview-series
          value={report.series.indexOf(series)}
          onChange={(event) => {
            const selected = report.series[Number(event.target.value)];
            if (selected) pick(seriesKey(selected));
          }}
        >
          {report.series.map((item, i) => (
            <option value={i} key={seriesKey(item)}>
              {options[i]}
            </option>
          ))}
        </select>
      </div>
      {series[lang].length > 24 && <p className="stats-sub">{series[lang]}</p>}
      <div
        className="overview-change"
        data-overview-metric={metric}
        aria-live="polite"
      >
        <span>{context}</span>
        {trend && (
          <strong data-overview-endpoints>
            {format(trend.first.value)}
            {trend.last && <> → {format(trend.last.value)}</>}
          </strong>
        )}
      </div>
      <div>
        <Chart
          comparison={false}
          preview
          values={{ current: values, previous: [] }}
          {...{ lang, unit, label }}
          title={t.dynamic}
          missing={metric === "estimate" ? t.noEstimate : t.noValues}
        >
          {() =>
            values.length > 0 && (
              <details className="stats-sources" data-overview-values>
                <summary>{t.exerciseValues}</summary>
                <p className="stats-sub">
                  {t.dailyPeak}.{" "}
                  {metric === "reps" && weights.size > 1 && t.repsNote}
                </p>
                <table className="stats-table" aria-label={t.dailyMetrics}>
                  <thead>
                    <tr>
                      <th scope="col">{t.day}</th>
                      <th scope="col">{label}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.map((point) => (
                      <tr key={point.date}>
                        <th scope="row">{day(point.date, lang)}</th>
                        <td>{format(point.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )
          }
        </Chart>
      </div>
    </Panel>
  );
}
