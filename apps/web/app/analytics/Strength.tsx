import { useState } from "react";
import type { StrengthSeries, StrengthPoint } from "@enix/api-client";
import {
  ArrowUpRight,
  Activity,
  ChartNoAxesCombined,
  Trophy,
} from "lucide-react";
import { analyticsText, type Locale } from "@enix/i18n";
import { Panel } from "@enix/ui";
import {
  amount,
  dailyPeaks,
  day,
  number,
  recentFacts,
  seriesKey,
  seriesLabel,
  unitName,
  type Metric,
} from "./selectors";
import { Chart, Sources, type View } from "./Panels";

type Selection = View & { series: StrengthSeries };

function measured(point: StrengthPoint, series: StrengthSeries, lang: Locale) {
  const t = analyticsText[lang];
  if (point.weight === null)
    return number(point.reps, lang) + " " + t.reps.toLocaleLowerCase(lang);
  return (
    (series.load === "assisted" ? t.assisted + " " : "") +
    amount(point.weight, series.unit, lang) +
    " × " +
    point.reps
  );
}

function Records({ ctx, series }: Selection) {
  const { lang, onSource, report } = ctx,
    t = analyticsText[lang];
  const reps = series.records.filter((r) => r.metric === "reps");
  const rows = [...series.records.filter((r) => r.metric !== "reps"), ...reps];
  return (
    <Panel className="stats-stack">
      <h2>
        {t.records}
        <Trophy size={21} />
      </h2>
      <p className="stats-sub">
        {t.recordsAsOf} {day(report.current.to, lang)}
      </p>
      {!rows.length ? (
        <p className="stats-empty">{t.noRecords}</p>
      ) : (
        <div className="stats-log stats-best">
          {rows.map(({ metric, source: p }) => {
            const estimated = metric === "estimate";
            const label = estimated
              ? t.estimate
              : metric === "weight"
                ? t.recordWeight
                : p.weight === null
                  ? t.recordBody
                  : t.recordReps;
            return (
              <button
                type="button"
                key={metric + p.sessionId + p.setId}
                data-analytics-source={p.sessionId}
                data-analytics-record={metric}
                data-set={p.setId}
                onClick={() => onSource(p.sessionId, p.revision, p.setId)}
              >
                <span>
                  <small>{label}</small>
                  <strong>
                    {estimated
                      ? amount(p.estimate, series.unit, lang)
                      : measured(p, series, lang)}
                  </strong>
                  <small>
                    {estimated && measured(p, series, lang) + " · "}
                    {day(p.date, lang)}
                  </small>
                </span>
                <ArrowUpRight size={19} aria-label={t.details} />
              </button>
            );
          })}
        </div>
      )}
      {!rows.some((r) => r.metric === "estimate") && (
        <p className="stats-sub">{t.noEstimate}</p>
      )}
      <details className="stats-sources" data-analytics-method>
        <summary>{t.method}</summary>
        <p>{t.formula}</p>
        <p className="stats-sub">
          {t.methodNote} {t.limits}
        </p>
      </details>
    </Panel>
  );
}

function Dynamics({ ctx, series }: Selection) {
  const { lang, onSource } = ctx,
    t = analyticsText[lang],
    body = series.load === "bodyweight";
  const [metric, choose] = useState<Metric>(body ? "reps" : "weight");
  const options: Metric[] = body ? ["reps"] : ["weight", "reps", "estimate"];
  const label = (key: Metric) =>
    series.load === "assisted" && key === "weight" ? t.assisted : t[key];
  const values = {
    current: dailyPeaks(series.points, metric),
    previous: dailyPeaks(series.previous, metric),
  };
  const unit = metric === "reps" ? "" : unitName(series.unit, lang);
  return (
    <Panel className="stats-stack">
      <h2>
        {t.dynamic}
        <ChartNoAxesCombined size={21} />
      </h2>
      {options.length > 1 && (
        <div className="stats-metrics" role="group" aria-label={t.metric}>
          {options.map((k) => (
            <button
              type="button"
              key={k}
              data-analytics-metric={k}
              aria-pressed={metric === k}
              onClick={() => choose(k)}
            >
              {label(k)}
            </button>
          ))}
        </div>
      )}
      <div>
        <p className="stats-sub">
          {label(metric)} · {t.peak.toLocaleLowerCase(lang)}
        </p>
        <Chart
          comparison={!!ctx.report.previous}
          {...{ lang, values, unit }}
          label={label(metric)}
          title={t.peak}
          missing={metric === "estimate" ? t.noEstimate : t.noValues}
        >
          {(period) => {
            const points =
              period === "current" ? series.points : series.previous;
            return (
              <>
                {values[period].length > 0 && (
                  <p className="stats-sub">
                    {t.dailyPeak}. {metric === "reps" && t.repsNote}
                  </p>
                )}
                {points.length > 0 && (
                  <Sources lang={lang} kind="strength" key={period + metric}>
                    {(limit) => (
                      <div
                        className="stats-log"
                        data-more={points.length > limit}
                      >
                        <b>
                          {t[period]} · {points.length}
                        </b>
                        {points
                          .slice(-limit)
                          .reverse()
                          .map((point) => (
                            <button
                              key={point.sessionId + point.setId}
                              type="button"
                              data-analytics-source={point.sessionId}
                              data-set={point.setId}
                              onClick={() =>
                                onSource(
                                  point.sessionId,
                                  point.revision,
                                  point.setId,
                                )
                              }
                            >
                              <span>
                                <strong>
                                  {day(point.date, lang)} ·{" "}
                                  {measured(point, series, lang)}
                                </strong>
                                {(point.estimate !== null ||
                                  metric === "estimate") && (
                                  <small>
                                    {t.estimate} ·{" "}
                                    {amount(point.estimate, series.unit, lang)}
                                  </small>
                                )}
                                {(point.recovery !== null || point.deload) && (
                                  <small>
                                    {[
                                      point.recovery !== null &&
                                        t.recovery +
                                          " " +
                                          point.recovery +
                                          "/5",
                                      point.deload && t.deload,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </small>
                                )}
                              </span>
                              <ArrowUpRight size={16} aria-label={t.details} />
                            </button>
                          ))}
                      </div>
                    )}
                  </Sources>
                )}
              </>
            );
          }}
        </Chart>
      </div>
    </Panel>
  );
}

function Observation({ ctx, series }: Selection) {
  const { lang, onSource } = ctx,
    t = analyticsText[lang];
  if (!ctx.report.previous || series.observation === "disabled") return null;
  const recent = recentFacts(series.points);
  const joint =
    recent.length === 3 &&
    series.observation !== "changed" &&
    series.observation !== "insufficient"
      ? series.recoveryObservation
      : null;
  return (
    <Panel className="stats-stack" data-analytics-trend={series.observation}>
      <h2>
        {t.recent}
        <Activity size={21} />
      </h2>
      {joint !== "bothDeclined" && <p>{t.observation[series.observation]}</p>}
      {joint && (
        <div className="stats-intro" data-analytics-recovery={joint}>
          <p>{t.recoveryObservation[joint]}</p>
          <p className="stats-sub">E04-1 · {t.recoverySource}</p>
        </div>
      )}
      {recent.length > 0 && (
        <div className="stats-recent">
          {recent.map(({ first, count, reps, weights }) => (
            <button
              type="button"
              key={first.sessionId}
              data-analytics-source={first.sessionId}
              onClick={() => onSource(first.sessionId, first.revision)}
            >
              <span>
                {day(first.date, lang)}{" "}
                <ArrowUpRight size={15} aria-label={t.details} />
              </span>
              <strong>
                {t.reps} · {reps}
              </strong>
              <small>
                {t.sets} · {count}
              </small>
              {weights[0] !== null && (
                <small>
                  {series.load === "assisted" ? t.assisted : t.weight} ·{" "}
                  {weights.map((n) => amount(n, series.unit, lang)).join(" / ")}
                </small>
              )}
              <small>
                {t.recovery} ·{" "}
                {first.recovery === null ? "—" : first.recovery + "/5"}
              </small>
              {first.deload && <small>{t.deload}</small>}
            </button>
          ))}
        </div>
      )}
      <p className="stats-sub">{t.trendNote}</p>
    </Panel>
  );
}
export function Strength({ ctx }: View) {
  const { report, lang } = ctx,
    t = analyticsText[lang];
  const [key, pick] = useState<string>();
  const series =
    report.series.find((s) => seriesKey(s) === key) ?? report.series[0];
  if (!series)
    return (
      <Panel className="stats-stack">
        <h2>{t.noSeries}</h2>
        <p className="stats-sub">{t.seriesNote}</p>
      </Panel>
    );
  return (
    <>
      <div className="stats-selector">
        <label className="field">
          {t.exercise}
          <select
            data-analytics-series
            value={report.series.indexOf(series)}
            onChange={(event) => {
              const next = report.series[Number(event.target.value)];
              if (next) pick(seriesKey(next));
            }}
          >
            {report.series.map((s, i) => (
              <option key={seriesKey(s)} value={i}>
                {i + 1}. {seriesLabel(s, lang)}
              </option>
            ))}
          </select>
        </label>
        <p className="stats-sub">{seriesLabel(series, lang)}</p>
      </div>
      <div className="stats-grid stats-strength" key={seriesKey(series)}>
        <Dynamics {...{ ctx, series }} />
        <Records {...{ ctx, series }} />
        <Observation {...{ ctx, series }} />
      </div>
      <p className="stats-sub">{t.seriesNote}</p>
    </>
  );
}
