import type {
  AnalyticsReport,
  Profile,
  StrengthPoint,
  StrengthSeries,
  ActivitySession,
} from "@enix/api-client";
import { analyticsText, libraryText, type Locale } from "@enix/i18n";

export type AnalyticsProps = {
  report: AnalyticsReport;
  profile: Profile;
  onSource: (sessionId: string, revision: number, setId?: string) => void;
};
export type Period = "current" | "previous";
export const periods = ["current", "previous"] as const;
export type Metric = "weight" | "reps" | "estimate";
export type Sample = { date: string; value: number };
export const absent = "—";

// Keep the vertical scale fixed when switching periods, including a zero-only series.
export function chartScale(values: Record<Period, Sample[]>) {
  const peak = (rows: Sample[]) =>
    rows.length ? rows.reduce((max, row) => Math.max(max, row.value), 0) : null;
  const current = peak(values.current);
  const previous = peak(values.previous);
  const high = Math.max(current ?? 0, previous ?? 0);
  const decimal = periods.some((k) =>
    values[k].some((row) => !Number.isInteger(row.value)),
  );
  return { current, previous, ceiling: high || 1, decimal };
}

export function number(
  value: number | null | undefined,
  lang: Locale,
  digits = 3,
) {
  return value == null
    ? absent
    : value.toLocaleString(lang, { maximumFractionDigits: digits });
}
export function unitName(unit: string, lang: Locale) {
  return unit === "none" ? "" : unit === "kg" && lang === "ru" ? "кг" : unit;
}
export function amount(
  n: number | null | undefined,
  unit: string,
  lang: Locale,
) {
  return n == null
    ? absent
    : [number(n, lang), unitName(unit, lang)].filter(Boolean).join(" ");
}

export function elapsed(ms: number, lang: Locale) {
  const t = analyticsText[lang];
  const seconds = Math.floor(ms / 1000);
  if (ms > 0 && seconds === 0) return "<1 " + t.second;
  const h = Math.floor(seconds / 3600),
    m = Math.floor(seconds / 60) % 60,
    s = seconds % 60;
  return (
    [
      h && number(h, lang) + " " + t.hour,
      m && m + " " + t.minute,
      s && s + " " + t.second,
    ]
      .filter(Boolean)
      .join(" ") || "0 " + t.second
  );
}

// Dates are civil days at the workout location, including when the account moves.
export function day(date: string, lang: Locale, short = false) {
  return new Date(date + "T00:00:00Z").toLocaleDateString(
    lang === "ru" ? "ru-RU" : "en-US",
    {
      day: "numeric",
      month: "short",
      year: short ? undefined : "numeric",
      timeZone: "UTC",
    },
  );
}
export function lookup(group: Record<string, string>, key: string) {
  return Object.hasOwn(group, key) ? (group[key] ?? key) : key;
}

export function compare<T>(
  current: T[],
  previous: T[],
  keyOf: (item: T) => string,
) {
  const rows = new Map<string, { key: string; current?: T; previous?: T }>();
  for (const period of periods) {
    for (const entry of period === "current" ? current : previous) {
      const key = keyOf(entry);
      const row = rows.get(key) ?? { key };
      row[period] = entry;
      rows.set(key, row);
    }
  }
  return [...rows.values()];
}
export function volumeKey(row: { load: string; unit: string }) {
  return row.load + "/" + row.unit;
}
export function sourceIndex(workouts: ActivitySession[]) {
  return new Map(workouts.map((row) => [row.sessionId, row]));
}
export function selectSources(
  index: ReturnType<typeof sourceIndex>,
  ids: string[],
) {
  const rows: ActivitySession[] = [];
  for (const id of new Set(ids)) {
    const row = index.get(id);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function seriesKey(s: StrengthSeries) {
  return JSON.stringify([
    s.exerciseId,
    s.version,
    s.equipment,
    s.side,
    s.load,
    s.unit,
  ]);
}
export function seriesDetails(s: StrengthSeries, lang: Locale) {
  const t = analyticsText[lang],
    lib = libraryText[lang];
  const side =
    s.side === "left" ? t.left : s.side === "right" ? t.right : t.both;
  return [
    lookup(lib.loads, s.load),
    s.load === "bodyweight"
      ? t.loggedUnit + " " + unitName(s.unit, lang)
      : unitName(s.unit, lang),
    side,
    s.equipment.map((name) => lookup(lib.equipmentNames, name)).join(" + "),
    "v" + s.version,
  ];
}

export function seriesLabel(s: StrengthSeries, lang: Locale) {
  return [s[lang], ...seriesDetails(s, lang)].filter(Boolean).join(" · ");
}

export function seriesOptions(items: StrengthSeries[], lang: Locale) {
  const count = new Map<string, number>();
  const short = items.map((s) => {
    const unit = s.load === "bodyweight" ? "" : unitName(s.unit, lang);
    const label = [s[lang], unit].filter(Boolean).join(" · ");
    count.set(label, (count.get(label) ?? 0) + 1);
    return label;
  });
  return short.map((label, i) =>
    count.get(label) === 1 ? label : seriesLabel(items[i]!, lang),
  );
}

// Default to reps when that is what changed at one recorded weight.
// Neither this choice nor the chart makes a judgment about performance.
export function preferredMetric(series: StrengthSeries): Metric {
  const values = series.points.length ? series.points : series.previous;
  if (series.load === "bodyweight" || !values.some((p) => p.weight !== null))
    return "reps";
  if (
    values.every((p) => p.weight === values[0]!.weight) &&
    values.some((p) => p.reps !== values[0]!.reps)
  )
    return "reps";
  return "weight";
}

export function dailyPeaks(points: StrengthPoint[], metric: Metric): Sample[] {
  const peaks = new Map<string, number>();
  for (const point of points) {
    const value = point[metric];
    if (value === null) continue;
    const saved = peaks.get(point.date);
    if (saved === undefined || value > saved) peaks.set(point.date, value);
  }
  return [...peaks]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}

export function recentFacts(points: StrengthPoint[]) {
  const sessions = new Map<string, StrengthPoint[]>();
  for (const point of points) {
    const sets = sessions.get(point.sessionId);
    if (sets) sets.push(point);
    else sessions.set(point.sessionId, [point]);
  }
  return [...sessions.values()].slice(-3).map((sets) => {
    const first = sets[0]!;
    return {
      first,
      count: sets.length,
      reps: sets.reduce((sum, p) => sum + p.reps, 0),
      weights: [...new Set(sets.map((p) => p.weight))],
    };
  });
}
