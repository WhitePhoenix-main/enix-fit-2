import type { ProgressPeriod, VolumeRow } from "@enix/api-client";
import { ChartColumn, Layers3, Timer, Gauge } from "lucide-react";
import { analyticsText, libraryText } from "@enix/i18n";
import { Panel } from "@enix/ui";
import { ExercisePreview, type ExerciseChoice } from "./ExercisePreview";
import {
  amount,
  chartScale,
  unitName,
  compare,
  day,
  elapsed,
  lookup,
  number,
  periods,
  volumeKey,
  type Period,
} from "./selectors";
import {
  Chart,
  Comparison,
  Workouts,
  type CompareRow,
  type View,
} from "./Panels";

function Activity({ ctx }: View) {
  const { lang, report } = ctx,
    t = analyticsText[lang];
  const series = (data: ProgressPeriod) =>
    data.activity.map((row) => ({ date: row.date, value: row.workSets }));
  const values = {
    current: series(report.current),
    previous: report.previous ? series(report.previous) : [],
  };
  return (
    <Panel className="stats-stack">
      <h2>
        {t.activity}
        <ChartColumn size={21} />
      </h2>
      <div>
        <p className="stats-sub">{t.dailyWork}</p>
        <Chart
          comparison={!!report.previous}
          {...{ lang, values }}
          label={t.workSets}
          title={t.dailyWork}
          missing={t.empty}
        >
          {(period) =>
            values[period].length > 0 && (
              <>
                <details className="stats-sources" data-analytics-days>
                  <summary>
                    {t.activeDays} · {report[period]?.days}
                  </summary>
                  <p className="stats-sub" data-daily-maximum>
                    {t.dayMaximum} · {number(chartScale(values)[period], lang)}
                  </p>
                  <table
                    className="stats-table"
                    aria-label={t[period] + " · " + t.dailyWork}
                  >
                    <thead>
                      <tr>
                        <th scope="col">{t.day}</th>
                        <th scope="col">{t.sessions}</th>
                        <th scope="col">{t.workSets}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report[period]?.activity.map((a) => (
                        <tr key={a.date}>
                          <th scope="row">{day(a.date, lang)}</th>
                          <td>{a.sessions}</td>
                          <td>{a.workSets}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            )
          }
        </Chart>
      </div>
    </Panel>
  );
}

function Summary({ ctx }: View) {
  const { report, lang } = ctx,
    t = analyticsText[lang];
  const fields = [
    "sessions",
    "days",
    "durationMs",
    "workSets",
    "warmupSets",
    "recovery",
    "recoveryCount",
  ] as const;
  const format = (period: Period, key: (typeof fields)[number]) => {
    const data = report[period];
    if (!data) return null;
    if (!data.sessions && key !== "sessions" && key !== "days") return "—";
    if (key === "durationMs")
      return data.workouts.every((w) => w.durationUnknown)
        ? "—"
        : elapsed(data.durationMs, lang);
    if (key === "recovery" && data.recovery !== null)
      return number(data.recovery, lang, 1) + " / 5";
    return number(data[key], lang);
  };
  return (
    <Panel className="stats-stack">
      <h2>
        {t.summary}
        <Timer size={21} />
      </h2>
      <Comparison
        comparison={!!report.previous}
        lang={lang}
        label={t.summary}
        rows={fields.map((k) => [
          t[k],
          format("current", k),
          format("previous", k),
          k,
        ])}
      />
      <p className="stats-sub">
        {t.countNote} {t.recoveryNote}
        {(report.current.workouts.some((w) => w.durationUnknown) ||
          report.previous?.workouts.some((w) => w.durationUnknown)) &&
          " " + t.timeNote}
      </p>
      <Workouts
        {...{ ctx }}
        kind="activity"
        ids={{
          current: report.current.workouts.map((w) => w.sessionId),
          previous: report.previous?.workouts.map((w) => w.sessionId),
        }}
      />
    </Panel>
  );
}

function Volume({ ctx }: View) {
  const { report, lang } = ctx,
    t = analyticsText[lang];
  const groups = compare(
    report.current.volumes,
    report.previous?.volumes ?? [],
    volumeKey,
  );
  return (
    <Panel className="stats-stack">
      <h2>
        {t.volume}
        <Layers3 size={21} />
      </h2>
      {!groups.length ? (
        <p className="stats-empty">{t.noSets}</p>
      ) : (
        <>
          {groups.map(({ key, current: a, previous: b }) => {
            const row = a ?? b!,
              title = lookup(libraryText[lang].loads, row.load);
            const rows: CompareRow[] = [];
            const add = (name: string, read: (r: VolumeRow) => string) =>
              rows.push([name, a ? read(a) : "—", b ? read(b) : "—"]);
            if (row.load !== "assisted" && row.load !== "bodyweight") {
              add(t.work, (r) => amount(r.work, r.unit, lang));
              add(t.warmup, (r) => amount(r.warmup, r.unit, lang));
            }
            add(t.workSets, (r) => number(r.workSets, lang));
            add(t.warmupSets, (r) => number(r.warmupSets, lang));
            if (a?.reps || b?.reps) add(t.reps, (r) => number(r.reps, lang));
            if (a?.durationSeconds || b?.durationSeconds)
              add(t.length, (r) => elapsed(r.durationSeconds * 1000, lang));
            if (a?.distanceMeters || b?.distanceMeters)
              add(t.distance, (r) => amount(r.distanceMeters, t.metre, lang));
            return (
              <section
                key={key}
                data-analytics-volume={row.load}
                data-unit={row.unit}
              >
                <h3>
                  {[title, unitName(row.unit, lang)]
                    .filter(Boolean)
                    .join(" · ")}
                </h3>
                <Comparison
                  comparison={!!report.previous}
                  {...{ lang, rows }}
                  label={title}
                />
                <Workouts
                  ctx={ctx}
                  kind="volume"
                  ids={{ current: a?.sessionIds, previous: b?.sessionIds }}
                />
              </section>
            );
          })}
          <p className="stats-sub">
            {t.volumeNote} {t.workNote}
          </p>
        </>
      )}
    </Panel>
  );
}

function Effort({ ctx }: View) {
  const { lang, report } = ctx,
    t = analyticsText[lang];
  return (
    <Panel className="stats-stack">
      <h2>
        {t.effort}
        <Gauge size={21} />
      </h2>
      <p className="stats-sub">{t.effortNote}</p>
      {(["rir", "rpe"] as const).map((scale) => {
        const inScale = (period: Period) =>
          report[period]?.effort.filter((r) => r.scale === scale) ?? [];
        const pairs = compare(inScale("current"), inScale("previous"), (b) =>
          String(b.value),
        ).sort((a, b) => Number(a.key) - Number(b.key));
        const max = pairs.reduce(
          (n, r) => Math.max(n, r.current?.count ?? 0, r.previous?.count ?? 0),
          1,
        );
        return (
          <section key={scale} data-analytics-effort={scale}>
            <h3>{scale.toUpperCase()}</h3>
            {pairs.length ? (
              <div>
                <div className="stats-bin">
                  <span>{t.rating}</span>
                  {periods.slice(0, report.previous ? 2 : 1).map((k) => (
                    <span key={k}>{t[k]}</span>
                  ))}
                </div>
                {pairs.map((pair) => (
                  <Workouts
                    key={pair.key}
                    ctx={ctx}
                    kind="effort"
                    ids={{
                      current: pair.current?.sessionIds,
                      previous: pair.previous?.sessionIds,
                    }}
                    title={
                      <span className="stats-bin">
                        <b>{number(Number(pair.key), lang)}</b>
                        {periods.slice(0, report.previous ? 2 : 1).map((k) => (
                          <span key={k}>
                            <span className="sr-only">{t[k]} · </span>
                            <b>{number(pair[k]?.count, lang)}</b>
                            <i
                              style={{
                                width:
                                  (100 * (pair[k]?.count ?? 0)) / max + "%",
                              }}
                            />
                          </span>
                        ))}
                        <span className="sr-only">{t.sources}</span>
                      </span>
                    }
                  />
                ))}
              </div>
            ) : (
              <p className="stats-sub">{t.noEffort}</p>
            )}
          </section>
        );
      })}
    </Panel>
  );
}
export function Overview({ ctx, ...choice }: View & ExerciseChoice) {
  const preview = !!choice.series && ctx.report.current.sessions > 0;
  return (
    <div className="stats-grid stats-overview" data-has-exercise={preview}>
      {preview ? (
        <ExercisePreview ctx={ctx} {...choice} />
      ) : (
        <Activity ctx={ctx} />
      )}
      <Summary ctx={ctx} />
      <Volume ctx={ctx} />
      <div className="overview-extra">
        {preview && <Activity ctx={ctx} />}
        <Effort ctx={ctx} />
      </div>
    </div>
  );
}

export function Muscles({ ctx }: View) {
  const { report, lang } = ctx,
    t = analyticsText[lang];
  const ranked = compare(
    report.current.muscles,
    report.previous?.muscles ?? [],
    (r) => r.muscle,
  ).sort(
    (a, b) =>
      (b.current?.direct ?? 0) - (a.current?.direct ?? 0) ||
      (b.current?.indirect ?? 0) - (a.current?.indirect ?? 0) ||
      (b.previous?.direct ?? 0) - (a.previous?.direct ?? 0) ||
      (b.previous?.indirect ?? 0) - (a.previous?.indirect ?? 0),
  );
  const max = ranked.reduce(
    (n, r) =>
      Math.max(
        n,
        r.current?.direct ?? 0,
        r.previous?.direct ?? 0,
        r.current?.indirect ?? 0,
        r.previous?.indirect ?? 0,
      ),
    1,
  );
  return (
    <>
      <div className="stats-intro">
        <h2>{t.split}</h2>
        <p className="stats-sub">{t.muscleNote}</p>
      </div>
      {!ranked.length ? (
        <Panel>
          <p className="stats-empty">{t.noMuscles}</p>
        </Panel>
      ) : (
        <div className="stats-muscles">
          {ranked.map(({ key, current, previous }) => {
            const name = lookup(libraryText[lang].muscles, key);
            const bar = (n?: number) => (
              <span className="stats-track">
                {number(n, lang)}
                <i style={{ width: (100 * (n ?? 0)) / max + "%" }} />
              </span>
            );
            return (
              <Panel key={key} data-analytics-muscle={key}>
                <h3>{name}</h3>
                <Comparison
                  comparison={!!report.previous}
                  lang={lang}
                  label={name}
                  rows={[
                    [t.direct, bar(current?.direct), bar(previous?.direct)],
                    [
                      t.indirect,
                      bar(current?.indirect),
                      bar(previous?.indirect),
                    ],
                    [
                      t.sessions,
                      number(current?.sessions, lang),
                      number(previous?.sessions, lang),
                    ],
                  ]}
                />
                <Workouts
                  ctx={ctx}
                  kind="muscle"
                  ids={{
                    current: current?.sessionIds,
                    previous: previous?.sessionIds,
                  }}
                />
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
