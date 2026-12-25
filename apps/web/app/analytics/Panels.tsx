import { useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import {
  Bar,
  ComposedChart,
  Line,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { analyticsText, type Locale } from "@enix/i18n";
import { Button } from "@enix/ui";
import {
  amount,
  chartScale,
  day,
  elapsed,
  number,
  periods,
  sourceIndex,
  selectSources,
  type Period,
  type Sample,
  type AnalyticsProps,
} from "./selectors";

export type View = {
  ctx: {
    report: AnalyticsProps["report"];
    lang: Locale;
    onSource: AnalyticsProps["onSource"];
    index: Record<Period, ReturnType<typeof sourceIndex>>;
  };
};

export type CompareRow = [
  label: string,
  current: ReactNode,
  previous: ReactNode,
  stat?: string,
];

export function Comparison({
  comparison,
  label,
  rows,
  lang,
}: {
  label: string;
  rows: CompareRow[];
  comparison: boolean;
  lang: Locale;
}) {
  const t = analyticsText[lang];
  return (
    <table aria-label={label} className="stats-table">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">{t.metric}</span>
          </th>
          {periods.slice(0, comparison ? 2 : 1).map((k) => (
            <th scope="col" key={k}>
              {t[k]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, a, b, key]) => (
          <tr key={name} data-analytics-stat={key}>
            <th scope="row">{name}</th>
            <td>{a}</td>
            {comparison && <td>{b}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Chart({
  comparison,
  lang,
  label,
  title,
  values,
  unit = "",
  trend,
  preview = false,
  missing,
  children,
}: {
  lang: Locale;
  label: string;
  title: string;
  comparison: boolean;
  values: Record<Period, Sample[]>;
  unit?: string;
  trend?: (period: Period) => ReactNode;
  preview?: boolean;
  missing: string;
  children: (period: Period) => ReactNode;
}) {
  const [selected, pick] = useState<Period>("current");
  const period = comparison ? selected : "current";
  const t = analyticsText[lang],
    data = values[period];
  const scale = chartScale(values);
  const tick = { fontSize: 11.5, fill: "var(--muted)" };
  return (
    <>
      {comparison ? (
        <div className="stats-periods" role="group" aria-label={title}>
          {periods.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={k === period}
              data-analytics-period={k}
              onClick={() => pick(k)}
            >
              {t[k]}
            </button>
          ))}
        </div>
      ) : null}
      {trend?.(period)}
      {data.length ? (
        <div
          className="stats-plot"
          data-analytics-chart={!preview || undefined}
          data-overview-chart={preview || undefined}
          role="group"
          aria-label={t[period] + " · " + label}
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart
              key={period + label}
              data={data}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              accessibilityLayer
              title={t[period] + " · " + label}
              barCategoryGap="18%"
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--line)"
                strokeDasharray="4 5"
              />
              <XAxis
                dataKey="date"
                padding={preview ? { left: 15, right: 15 } : undefined}
                interval="preserveStartEnd"
                minTickGap={14}
                tickMargin={8}
                tick={tick}
                axisLine={false}
                tickLine={false}
                tickFormatter={(date: string) => day(date, lang, true)}
              />
              <YAxis
                width={42}
                allowDecimals={scale.decimal}
                domain={[0, scale.ceiling]}
                tick={tick}
                axisLine={false}
                tickLine={false}
                tickFormatter={(n: number) =>
                  n >= 1000
                    ? n.toLocaleString(lang, {
                        notation: "compact",
                        maximumFractionDigits: 1,
                      })
                    : number(n, lang, 5)
                }
              />
              <Tooltip
                isAnimationActive={false}
                cursor={
                  preview
                    ? { stroke: "var(--muted)", strokeDasharray: "4 4" }
                    : { fill: "var(--chip)" }
                }
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  fontSize: 13,
                }}
                itemStyle={{ color: "var(--ink)" }}
                labelFormatter={(value) => day(String(value), lang)}
                formatter={(v) => amount(Number(v), unit, lang)}
              />
              {preview ? (
                <Line
                  dataKey="value"
                  name={label}
                  type="linear"
                  stroke="var(--chart)"
                  strokeWidth={2.75}
                  dot={
                    data.length > 35
                      ? false
                      : { fill: "var(--surface)", strokeWidth: 2.5, r: 4.25 }
                  }
                  activeDot={{
                    fill: "var(--chart)",
                    stroke: "var(--surface)",
                    r: 6,
                  }}
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  dataKey="value"
                  name={label}
                  fill={period === "current" ? "var(--chart)" : "var(--muted)"}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                  maxBarSize={62}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="stats-empty">
          {t[period]} · {missing}
        </p>
      )}
      {children(period)}
    </>
  );
}

type SourcesKind = "activity" | "muscle" | "volume" | "effort" | "strength";

export function Sources({
  lang,
  kind,
  title,
  children,
}: {
  lang: Locale;
  kind: SourcesKind;
  title?: ReactNode;
  children: (limit: number) => ReactNode;
}) {
  const t = analyticsText[lang];
  const [open, show] = useState(false);
  const [limit, extend] = useState(20);
  return (
    <details
      className="stats-sources"
      data-analytics-sources={kind}
      onToggle={(event) => show(event.currentTarget.open)}
    >
      <summary>
        {title ?? (kind === "strength" ? t.sourceSets : t.sources)}
        <ChevronDown size={16} aria-hidden />
      </summary>
      {open && children(limit)}
      {open && (
        <Button
          variant="outline"
          className="stats-more"
          onClick={() => extend(limit + 20)}
        >
          {t.more}
        </Button>
      )}
    </details>
  );
}

export function Workouts({
  ctx,
  kind,
  ids,
  title,
}: View & {
  kind: Exclude<SourcesKind, "strength">;
  ids: Partial<Record<Period, string[]>>;
  title?: ReactNode;
}) {
  const { lang, index, onSource } = ctx;
  const t = analyticsText[lang];
  return (
    <Sources {...{ kind, lang, title }}>
      {(limit) =>
        periods.map((k) => {
          const rows = selectSources(index[k], ids[k] ?? []);
          if (!rows.length) return null;
          return (
            <div key={k} className="stats-log" data-more={rows.length > limit}>
              <b>
                {t[k]} · {rows.length}
              </b>
              {rows.slice(0, limit).map((r) => (
                <button
                  type="button"
                  key={r.sessionId}
                  data-analytics-source={r.sessionId}
                  onClick={() => onSource(r.sessionId, r.revision)}
                >
                  <span>
                    <strong>
                      {day(r.date, lang)} · {r.title}
                    </strong>
                    <small>
                      {t.workSets} {r.workSets} · {t.warmupSets} {r.warmupSets}{" "}
                      {!r.durationUnknown && "· " + elapsed(r.durationMs, lang)}
                    </small>
                    {(r.recovery !== null || r.deload) && (
                      <small>
                        {[
                          r.recovery !== null &&
                            t.recovery + " " + r.recovery + "/5",
                          r.deload && t.deload,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </span>
                  <ArrowUpRight aria-label={t.details} size={16} />
                </button>
              ))}
            </div>
          );
        })
      }
    </Sources>
  );
}
