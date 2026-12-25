import { useState } from "react";
import {
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  History,
  Pencil,
  Plus,
  Ruler,
  Target,
  Trash2,
} from "lucide-react";
import {
  Line,
  LineChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BodyBook, BodyEntry, BodyGoal, Profile } from "@enix/api-client";
import { bodyText, type Locale } from "@enix/i18n";
import { Button, Panel } from "@enix/ui";
import {
  chartData,
  dateText,
  difference,
  displayUnit,
  measureText,
  metricLimit,
  metricName,
  number,
  readingAxis,
  timeline,
  type Action,
  type Measure,
  type Unit,
} from "./bodyModel";

type Open = (action: Action, entry?: BodyEntry) => void;
type Props = {
  profile: Profile;
  book: BodyBook;
  metric: string;
  change: (metric: string) => void;
  open: Open;
  saved: boolean;
};

function Reading({
  value,
  lang,
  unit,
}: {
  value: Measure;
  lang: Locale;
  unit: Unit;
}) {
  return (
    <>
      {value.unit !== unit && (
        <span className="bm-source">
          {bodyText[lang].recorded} · {measureText(value, lang)}
        </span>
      )}
      <span>{measureText(value, lang, unit, "detail")}</span>
    </>
  );
}

function Trend({
  rows,
  unit,
  label,
  lang,
}: {
  rows: BodyEntry[];
  unit: Unit;
  label: string;
  lang: Locale;
}) {
  const t = bodyText[lang],
    latest = rows.at(-1),
    first = rows[0];
  const tick = { fontSize: 11.5, fill: "var(--muted)" };
  const description = label + " · " + t.units[unit];
  const data = chartData(rows, unit);
  const y = readingAxis(data, unit, lang);
  const acrossYears = latest?.date.slice(0, 4) !== first?.date.slice(0, 4);
  return (
    <Panel className="bm-stack">
      <h2>
        {label}
        <ChartNoAxesCombined size={21} />
      </h2>
      {!latest || !first ? (
        <div className="bm-empty" data-body-empty>
          <Ruler size={29} />
          <h3>{t.empty}</h3>
          <p className="bm-meta">{t.emptyHint}</p>
        </div>
      ) : (
        <>
          <div className="bm-kpis">
            <div>
              <p className="bm-meta">{t.last}</p>
              <strong data-body-current>
                {measureText(latest, lang, unit, "summary")}
              </strong>
              <p className="bm-meta">
                <time dateTime={latest.date}>
                  {dateText(latest.date, lang)}
                </time>
              </p>
            </div>
            {rows.length > 1 && (
              <div>
                <p className="bm-meta">{t.since}</p>
                <strong data-body-delta>
                  {difference(latest, first, unit, lang, "summary")}
                </strong>
                <p className="bm-meta">
                  <time dateTime={first.date}>
                    {dateText(first.date, lang)}
                  </time>
                </p>
              </div>
            )}
          </div>
          <details data-body-details className="bm-details">
            <summary data-body-details-toggle>
              {t.details}
              <ChevronDown size={18} />
            </summary>
            <dl>
              <div>
                <dt>{t.last}</dt>
                <dd data-body-detail-current>
                  <Reading value={latest} {...{ lang, unit }} />
                </dd>
              </div>
              {rows.length > 1 && (
                <>
                  <div>
                    <dt>{t.first}</dt>
                    <dd data-body-detail-first>
                      <Reading value={first} {...{ lang, unit }} />
                    </dd>
                  </div>
                  <div>
                    <dt>{t.since}</dt>
                    <dd data-body-detail-delta>
                      {difference(latest, first, unit, lang, "detail")}
                    </dd>
                  </div>
                </>
              )}
            </dl>
            <p className="bm-meta">{t.rounding}</p>
          </details>
          <div
            className="bm-plot"
            data-body-chart
            role="group"
            aria-label={t.chart + " · " + description}
            aria-describedby="bm-guidance"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart
                data={data}
                margin={{
                  top: 12,
                  bottom: 3,
                  left: 0,
                  right: acrossYears ? 56 : 33,
                }}
                title={t.chart + " · " + description}
                accessibilityLayer
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--line)"
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="date"
                  interval="preserveStartEnd"
                  minTickGap={16}
                  tickMargin={10}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: string) =>
                    value ? dateText(value, lang, !acrossYears) : ""
                  }
                />
                <YAxis
                  width={y.width}
                  domain={y.domain}
                  ticks={y.ticks}
                  interval={0}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(n: number) => number(n, lang)}
                />
                <Tooltip
                  isAnimationActive={false}
                  labelFormatter={(value) =>
                    value ? dateText(String(value), lang) : ""
                  }
                  formatter={(v) =>
                    number(Number(v), lang) + " " + t.units[unit]
                  }
                  cursor={{ stroke: "var(--muted)" }}
                  contentStyle={{
                    background: "var(--surface)",
                    borderRadius: 10,
                    border: "1px solid var(--line)",
                    fontSize: 13,
                  }}
                  itemStyle={{ color: "var(--ink)" }}
                />
                <Line
                  name={t.reading}
                  type="linear"
                  dataKey="amount"
                  isAnimationActive={false}
                  connectNulls={false}
                  stroke="var(--chart)"
                  strokeWidth={2.5}
                  dot={{ fill: "var(--surface)", strokeWidth: 2.5, r: 4 }}
                  activeDot={{ fill: "var(--chart)", r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="bm-meta" id="bm-guidance">
            {t.chartHint}
          </p>
        </>
      )}
    </Panel>
  );
}

function Goal({
  latest,
  unit,
  goal,
  lang,
  open,
}: {
  latest: BodyEntry | undefined;
  unit: Unit;
  goal: BodyGoal | undefined;
  lang: Locale;
  open: Open;
}) {
  const t = bodyText[lang];
  return (
    <Panel className="bm-stack bm-goal">
      <h2>
        {t.goal}
        <Target size={21} />
      </h2>
      {goal ? (
        <div className="bm-stack">
          <strong data-body-goal>
            {measureText(goal, lang, unit, "summary")}
          </strong>
          {latest && (
            <div className="bm-remaining">
              <span>{t.remaining}</span>
              <b data-body-remaining>
                {difference(goal, latest, unit, lang, "summary")}
              </b>
            </div>
          )}
          <details className="bm-details" data-body-goal-details>
            <summary data-body-goal-toggle>
              {t.goalDetails}
              <ChevronDown size={18} />
            </summary>
            <dl>
              <div>
                <dt>{t.goal}</dt>
                <dd data-body-detail-goal>
                  <Reading value={goal} {...{ lang, unit }} />
                </dd>
              </div>
              {latest && (
                <>
                  <div>
                    <dt>{t.last}</dt>
                    <dd>
                      <Reading value={latest} {...{ lang, unit }} />
                    </dd>
                  </div>
                  <div>
                    <dt>{t.remaining}</dt>
                    <dd data-body-detail-remaining>
                      {difference(goal, latest, unit, lang, "detail")}
                    </dd>
                  </div>
                </>
              )}
            </dl>
            <p className="bm-meta">{t.rounding}</p>
          </details>
        </div>
      ) : (
        <div>
          <h3>{t.noGoal}</h3>
          <p className="bm-meta">{t.goalHint}</p>
        </div>
      )}
      <div className="bm-actions">
        <Button
          variant="outline"
          data-body-set-goal
          onClick={() => open("setGoal")}
        >
          {goal ? <Pencil size={16} /> : <Plus size={17} />}
          {goal ? t.changeGoal : t.labels.setGoal}
        </Button>
        {goal && (
          <Button
            variant="quiet"
            data-body-clear-goal
            onClick={() => open("clearGoal")}
          >
            <Trash2 size={16} />
            {t.clear}
          </Button>
        )}
      </div>
    </Panel>
  );
}

function Log({
  rows,
  lang,
  unit,
  open,
}: {
  rows: BodyEntry[];
  lang: Locale;
  unit: Unit;
  open: Open;
}) {
  const t = bodyText[lang];
  const [limit, extend] = useState(20);
  const converted = rows.some((row) => row.unit !== unit);
  return (
    <Panel className="bm-stack" data-body-history>
      <h2>
        {t.history} · {rows.length}
        <History size={21} />
      </h2>
      <table className="bm-table" aria-label={t.history}>
        <thead>
          <tr>
            <th scope="col">{t.date}</th>
            <th scope="col">{t.recorded}</th>
            {converted && <th scope="col">{t.converted}</th>}
            <th scope="col">
              <span className="sr-only">{t.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows
            .slice(-limit)
            .reverse()
            .map((row) => {
              const date = dateText(row.date, lang);
              return (
                <tr key={row.id} data-body-row={row.id}>
                  <th scope="row">
                    <time dateTime={row.date}>{date}</time>
                  </th>
                  <td data-body-original>{measureText(row, lang)}</td>
                  {converted && (
                    <td data-body-converted>{measureText(row, lang, unit)}</td>
                  )}
                  <td>
                    <div className="bm-tools">
                      <button
                        type="button"
                        aria-label={t.edit + " · " + date}
                        data-body-edit={row.id}
                        onClick={() => open("editEntry", row)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        aria-label={t.remove + " · " + date}
                        data-body-remove={row.id}
                        onClick={() => open("removeEntry", row)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      {limit < rows.length && (
        <Button
          data-body-more
          variant="outline"
          onClick={() => extend(limit + 20)}
        >
          {t.more} · {rows.length - limit}
        </Button>
      )}
      {converted && <p className="bm-meta">{t.conversion}</p>}
    </Panel>
  );
}

export function Measurements({
  profile,
  book,
  metric,
  change,
  open,
  saved,
}: Props) {
  const { locale: lang } = profile,
    t = bodyText[lang],
    label = metricName(book, metric, lang);
  const rows = timeline(book.entries, metric);
  const unit = displayUnit(metric, profile.unit),
    goal = book.goals.find((g) => g.metric === metric);
  return (
    <div className="bm-stack">
      <div className="bm-heading">
        <label className="field">
          {t.metric}
          <select
            data-body-metric
            value={metric}
            onChange={(event) => change(event.target.value)}
          >
            <option value="weight">{t.weight}</option>
            <option value="fat">{t.fat}</option>
            {book.metrics.map((m) => (
              <option key={m.key} value={m.key}>
                {m.name} · {t.units[displayUnit(m.key, profile.unit)]}
              </option>
            ))}
          </select>
        </label>
        <div className="bm-actions">
          <Button
            variant="outline"
            data-body-add-metric
            disabled={book.metrics.length >= metricLimit}
            onClick={() => open("addMetric")}
          >
            <Ruler size={18} />
            {t.custom}
          </Button>
          <Button data-body-add-entry onClick={() => open("addEntry")}>
            <Plus size={18} />
            {t.newEntry}
          </Button>
        </div>
      </div>
      {book.metrics.length >= metricLimit && (
        <p className="bm-meta">{t.errors.metricLimit}</p>
      )}
      {saved && (
        <p className="bm-saved" role="status">
          <Check size={16} />
          {t.saved}
        </p>
      )}
      <div className="bm-grid">
        <Trend {...{ rows, unit, lang, label }} key={metric} />
        <Goal
          key={"goal-" + metric}
          latest={rows.at(-1)}
          {...{ unit, goal, lang, open }}
        />
      </div>
      {rows.length > 0 && <Log key={metric} {...{ rows, lang, unit, open }} />}
    </div>
  );
}
