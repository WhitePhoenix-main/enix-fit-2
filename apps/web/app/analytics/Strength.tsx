import type { StrengthSeries, StrengthPoint } from "@enix/api-client";
import {
  ArrowUpRight,
  Activity,
  ChartNoAxesCombined,
  Trophy,
} from "lucide-react";
import { analyticsText, strengthText, type Locale } from "@enix/i18n";
import { Panel } from "@enix/ui";
import {
  amount,
  dailyPeaks,
  day,
  recentFacts,
  seriesDetails,
  seriesKey,
  seriesOptions,
  unitName,
  type Metric,
  type Period,
  type Sample,
} from "./selectors";
import { Chart, Sources, type View } from "./Panels";
import { strengthTrend, strengthValue } from "./strengthTrend";
import "./strength.css";

type Selection = View & { series: StrengthSeries };
type MetricControl = { metric: Metric; choose: (value: Metric) => void };
type StrengthProps = View &
  MetricControl & { selectedKey?: string; pick: (key: string) => void };

function measured(point: StrengthPoint, series: StrengthSeries, lang: Locale) {
  const t = analyticsText[lang];
  if (point.weight === null)
    return strengthValue(point.reps, "reps", series.unit, lang);
  return (
    (series.load === "assisted" ? t.assisted + " " : "") +
    amount(point.weight, series.unit, lang) +
    " × " +
    point.reps
  );
}

function Records({ ctx, series }: Selection) {
  const { lang, onSource, report } = ctx,
    t = analyticsText[lang],
    s = strengthText[lang];
  const reps = series.records.filter((r) => r.metric === "reps");
  const rows = [...series.records.filter((r) => r.metric !== "reps"), ...reps];
  return (
    <Panel className="stats-stack strength-records">
      <h2>
        {t.records}
        <Trophy size={21} aria-hidden />
      </h2>
      <p className="stats-sub">
        {t.recordsAsOf} {day(report.current.to, lang)}
      </p>
      {!rows.length ? (
        <p className="stats-empty">{t.noRecords}</p>
      ) : (
        <div className="stats-log stats-best">
          {rows.map(({ metric, source: p }) => {
            const weight = amount(p.weight, series.unit, lang);
            const reps = strengthValue(p.reps, "reps", series.unit, lang);
            const estimated = metric === "estimate";
            const heaviest = metric === "weight";
            const byWeight =
              series.load === "assisted" ? s.assistedAt : s.repsAt;
            const label = estimated
              ? t.estimate
              : heaviest
                ? t.recordWeight
                : p.weight === null
                  ? t.recordBody
                  : byWeight(weight);
            const value = estimated
              ? amount(p.estimate, series.unit, lang)
              : heaviest
                ? weight
                : reps;
            const detail = estimated
              ? measured(p, series, lang)
              : heaviest
                ? reps
                : null;
            return (
              <button
                type="button"
                key={metric + p.sessionId + p.setId}
                data-analytics-source={p.sessionId}
                data-analytics-record={metric}
                data-set={p.setId}
                data-revision={p.revision}
                title={s.openSet}
                onClick={() => onSource(p.sessionId, p.revision, p.setId)}
              >
                <span>
                  <b>{label}</b>
                  <small>
                    <time dateTime={p.date}>{day(p.date, lang)}</time>
                    {detail && " · " + detail}
                  </small>
                </span>
                <strong>{value}</strong>
                <ArrowUpRight size={18} aria-label={s.openSet} />
              </button>
            );
          })}
        </div>
      )}
      <details className="stats-sources" data-analytics-method>
        <summary>{t.method}</summary>
        {!rows.some((r) => r.metric === "estimate") && (
          <p className="stats-sub">{t.noEstimate}</p>
        )}
        <p>{t.formula}</p>
        <p className="stats-sub">
          {t.methodNote} {t.limits}
        </p>
      </details>
    </Panel>
  );
}

function Trend({
  peaks,
  metric,
  unit,
  lang,
  period,
  label,
}: {
  peaks: Sample[];
  metric: Metric;
  unit: string;
  lang: Locale;
  period: Period;
  label: string;
}) {
  const trend = strengthTrend(peaks);
  if (!trend) return null;
  const { first, last, change } = trend;
  const sameYear = !!last && first.date.slice(0, 4) === last.date.slice(0, 4);
  const s = strengthText[lang];
  const format = (value: number, signed = false) =>
    strengthValue(value, metric, unit, lang, signed);
  const firstValue = format(first.value);
  const lastValue = last && format(last.value);
  const difference = change === null ? null : format(change, true);
  const wide =
    !sameYear ||
    [firstValue, lastValue, difference].some(
      (value) => value && value.length > 9,
    );
  return (
    <div
      className="strength-summary"
      data-strength-trend={period}
      aria-live="polite"
      aria-atomic="true"
    >
      <dl aria-label={label} data-wide={wide}>
        <div data-strength-point={last ? "first" : "single"}>
          <dt>
            {last && <span className="sr-only">{s.firstDay} </span>}
            <time dateTime={first.date}>{day(first.date, lang, sameYear)}</time>
          </dt>
          <dd>{firstValue}</dd>
        </div>
        {last && (
          <>
            <div data-strength-point="last">
              <dt>
                <span className="sr-only">{s.lastDay} </span>
                <time dateTime={last.date}>
                  {day(last.date, lang, sameYear)}
                </time>
              </dt>
              <dd>{lastValue}</dd>
            </div>
            <div data-strength-change>
              <dt>{s.difference}</dt>
              <dd>{difference}</dd>
            </div>
          </>
        )}
      </dl>
      {!last && <p className="stats-sub">{s.singleDay}</p>}
    </div>
  );
}

function Dynamics({
  ctx,
  series,
  metric: selectedMetric,
  choose,
}: Selection & MetricControl) {
  const { lang, onSource } = ctx,
    t = analyticsText[lang],
    body = series.load === "bodyweight";
  const metric = body ? "reps" : selectedMetric;
  const options: Metric[] = body ? ["reps"] : ["weight", "reps", "estimate"];
  const label = (key: Metric) =>
    series.load === "assisted" && key === "weight" ? t.assisted : t[key];
  const values = {
    current: dailyPeaks(series.points, metric),
    previous: dailyPeaks(series.previous, metric),
  };
  const unit =
    metric === "reps" ? strengthText[lang].reps : unitName(series.unit, lang);
  return (
    <Panel className="stats-stack strength-performance">
      <h2>
        {t.dynamic}
        <ChartNoAxesCombined size={21} aria-hidden />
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
        <Chart
          comparison={!!ctx.report.previous}
          {...{ lang, values, unit }}
          label={label(metric)}
          title={t.period}
          trend={(period) => (
            <Trend
              {...{ lang, metric, period }}
              label={label(metric)}
              peaks={values[period]}
              unit={series.unit}
            />
          )}
          missing={metric === "estimate" ? t.noEstimate : t.noValues}
        >
          {(period) => {
            const points =
              period === "current" ? series.points : series.previous;
            return (
              <>
                {values[period].length > 0 && (
                  <p className="stats-sub">
                    {t.dailyPeak}. {metric === "reps" && !body && t.repsNote}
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
        <Activity size={21} aria-hidden />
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
export function Strength({
  ctx,
  selectedKey,
  pick,
  metric,
  choose,
}: StrengthProps) {
  const { report, lang } = ctx,
    t = analyticsText[lang];
  const series =
    report.series.find((s) => seriesKey(s) === selectedKey) ?? report.series[0];
  if (!series)
    return (
      <Panel className="stats-stack">
        <h2>{t.noSeries}</h2>
        <p className="stats-sub">{t.seriesNote}</p>
      </Panel>
    );
  const options = seriesOptions(report.series, lang);
  const [load, unit, ...details] = seriesDetails(series, lang);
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
                {options[i]}
              </option>
            ))}
          </select>
        </label>
        <p className="stats-sub">
          {[
            series[lang].length > 24 && series[lang],
            load,
            series.load === "bodyweight" && unit,
            ...details,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="stats-grid stats-strength" key={seriesKey(series)}>
        <Dynamics {...{ ctx, series, metric, choose }} />
        <Records {...{ ctx, series }} />
        <Observation {...{ ctx, series }} />
      </div>
      <p className="stats-sub">{t.seriesNote}</p>
    </>
  );
}
