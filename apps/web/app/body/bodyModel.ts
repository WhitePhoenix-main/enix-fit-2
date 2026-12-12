import type {
  BodyBook,
  BodyCommand,
  BodyEntry,
  BodyGoal,
  Profile,
} from "@enix/api-client";
import { bodyText, type Locale } from "@enix/i18n";

export type Unit = BodyEntry["unit"];
export type Action = BodyCommand["action"];
export type Measure = Pick<BodyEntry, "value" | "unit">;
export type FormState = {
  action: Action;
  baseRevision: number;
  id: string | null;
  metric: string;
  name: string;
  date: string;
  unit: Unit;
  value: string;
};
export type Failure = keyof typeof bodyText.ru.errors;
type Values = Omit<BodyCommand, "operationId">;
type Validation =
  { values: Values; error: null } | { values: null; error: Failure };
export const minimumDate = "1970-01-01",
  maximumDate = "9998-12-31",
  metricLimit = 50;

export function units(metric: string): readonly Unit[] {
  if (metric === "weight") return ["kg", "lb"];
  if (metric === "fat") return ["percent"];
  return ["cm", "in"];
}
export function displayUnit(
  metric: string,
  profileUnit: Profile["unit"],
): Unit {
  return metric === "weight"
    ? profileUnit
    : metric === "fat"
      ? "percent"
      : profileUnit === "kg"
        ? "cm"
        : "in";
}

export function metricName(book: BodyBook, metric: string, lang: Locale) {
  if (metric === "weight" || metric === "fat") return bodyText[lang][metric];
  return (
    book.metrics.find((x) => x.key === metric)?.name ?? bodyText[lang].unknown
  );
}

// International avoirdupois pound and inch. Derive displays from the recorded
// decimal each time. Form values and commands always use the source amount.
export function comparable({ unit, value }: Measure, target: Unit) {
  if (unit === target) return value;
  if (unit === "kg" && target === "lb") return value / 0.45359237;
  if (unit === "lb" && target === "kg") return value * 0.45359237;
  if (unit === "in" && target === "cm") return value * 2.54;
  if (unit === "cm" && target === "in") return value / 2.54;
  throw new RangeError("Incompatible measurement units");
}
export function number(value: number, lang: Locale) {
  return value.toLocaleString(lang, { maximumFractionDigits: 4 });
}
export function measureText(m: Measure, lang: Locale, target = m.unit) {
  return (
    number(comparable(m, target), lang) + " " + bodyText[lang].units[target]
  );
}
export function difference(a: Measure, b: Measure, target: Unit, lang: Locale) {
  const left = comparable(a, target),
    right = comparable(b, target);
  // Converting an exact match such as 10.2 in and 25.908 cm can move the
  // result by a final binary digit. Keep real changes below display precision.
  const tolerance = 2 * Number.EPSILON * Math.max(left, right);
  const d = Math.abs(left - right) <= tolerance ? 0 : left - right;
  const abs = Math.abs(d);
  const text =
    abs > 0 && abs < 0.00005 ? "< " + number(0.0001, lang) : number(abs, lang);
  const t = bodyText[lang];
  const unit = target === "percent" ? t.points : t.units[target];
  return (d === 0 ? "" : d > 0 ? "+" : "−") + text + " " + unit;
}
export function dateText(date: string, lang: Locale, short = false) {
  return new Date(date + "T00:00:00Z").toLocaleDateString(lang, {
    day: "numeric",
    month: "short",
    year: short ? undefined : "numeric",
    timeZone: "UTC",
  });
}
export function timeline(entries: BodyEntry[], metric: string) {
  return entries
    .filter((row) => row.metric === metric)
    .sort((a, b) => a.date.localeCompare(b.date));
}
export function chartData(rows: BodyEntry[], target: Unit) {
  const result: Array<{ date: string; amount: number | null }> = [];
  let last: number | undefined;
  for (const entry of rows) {
    const time = Date.parse(entry.date);
    // A missing span gets an unlabelled break, never an inferred measurement.
    if (last !== undefined && time - last > 86400000)
      result.push({ date: "", amount: null });
    result.push({ date: entry.date, amount: comparable(entry, target) });
    last = time;
  }
  return result;
}

// Pick regular divisions in ten-thousandths, the finest precision displayed.
// Axis limits can be rounded outwards without rounding the measurements.
export function readingAxis(
  data: ReturnType<typeof chartData>,
  unit: Unit,
  lang: Locale,
) {
  const scale = 10_000;
  let low = Infinity;
  let high = 0;
  for (const { amount } of data) {
    if (amount === null) continue;
    low = Math.min(low, amount * scale);
    high = Math.max(high, amount * scale);
  }
  if (!Number.isFinite(low)) low = 0;
  const span = high - low || (high ? high * 0.02 : scale);
  const target = Math.max(1, span / 4);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step =
    magnitude * [1, 2, 5, 10].find((factor) => factor * magnitude >= target)!;
  const start = Math.max(0, Math.floor(low / step - 0.2) * step);
  const end = Math.min(
    unit === "percent" ? 100 * scale : Infinity,
    Math.ceil(high / step + 0.2) * step,
  );
  const ticks: number[] = [];
  for (let n = start; n <= end; n += step) ticks.push(n / scale);
  // Tabular Manrope digits at 11.5 px, including grouping separators and tick margin.
  const width = Math.max(
    42,
    ...ticks.map((n) => number(n, lang).length * 8 + 20),
  );
  return {
    ticks,
    width,
    domain: [start / scale, end / scale] as [number, number],
  };
}

export function beginForm(
  action: Action,
  book: BodyBook,
  profile: Profile,
  metric: string,
  today: string,
  entry?: BodyEntry,
): FormState {
  const goal =
    action === "setGoal" || action === "clearGoal"
      ? book.goals.find((g) => g.metric === metric)
      : undefined;
  const row: BodyEntry | BodyGoal | undefined = entry ?? goal;
  return {
    action,
    baseRevision: book.revision,
    id: entry?.id ?? null,
    metric,
    name: "",
    date: entry?.date ?? today,
    unit: row?.unit ?? displayUnit(metric, profile.unit),
    value: row
      ? row.value.toLocaleString(profile.locale, {
          maximumFractionDigits: 3,
          useGrouping: false,
        })
      : "",
  };
}

export function parseAmount(text: string, percent: boolean) {
  const normalized = text.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(normalized)) return null;
  const value = Number(normalized);
  return percent
    ? value >= 0 && value <= 100
      ? value
      : null
    : value > 0 && value <= 9999.999
      ? value
      : null;
}
export function validDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= minimumDate &&
    date <= maximumDate &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

export function validate(state: FormState, book: BodyBook): Validation {
  const { action, baseRevision, metric, date, unit, id } = state;
  const invalid = (error: Failure): Validation => ({ values: null, error });
  if (baseRevision !== book.revision) return invalid("conflict");
  const base: Values = {
    action,
    baseRevision,
    id: null,
    metric: null,
    date: null,
    value: null,
    name: null,
    unit: null,
  };
  if (action === "addMetric") {
    const name = state.name.trim();
    if (book.metrics.length >= metricLimit) return invalid("metricLimit");
    if (!name || name.length > 48 || /\p{Cc}/u.test(state.name))
      return invalid("name");
    if (book.metrics.some((m) => m.name.toLowerCase() === name.toLowerCase()))
      return invalid("duplicateMetric");
    return { values: { ...base, name }, error: null };
  }
  if (
    metric !== "weight" &&
    metric !== "fat" &&
    !book.metrics.some((x) => x.key === metric)
  )
    return invalid("conflict");
  if (action === "editEntry" || action === "removeEntry") {
    if (!id || !book.entries.some((x) => x.id === id && x.metric === metric))
      return invalid("conflict");
    if (action === "removeEntry")
      return { values: { ...base, id }, error: null };
  }
  if (action === "clearGoal") {
    if (!book.goals.some((g) => g.metric === metric))
      return invalid("conflict");
    return { values: { ...base, metric }, error: null };
  }
  if (!units(metric).includes(unit)) return invalid("invalid");
  if (action !== "setGoal") {
    if (!validDate(date)) return invalid("date");
    if (
      book.entries.some(
        (r) =>
          r.metric === metric &&
          r.date === date &&
          (action === "addEntry" || r.id !== id),
      )
    )
      return invalid("duplicateDay");
  }
  const value = parseAmount(state.value, metric === "fat");
  if (value === null) return invalid(metric === "fat" ? "percent" : "value");
  return {
    values: {
      ...base,
      metric,
      value,
      unit,
      id: action === "editEntry" ? id : null,
      date: action === "setGoal" ? null : date,
    },
    error: null,
  };
}

export function commandFor(values: Values): BodyCommand {
  return { ...values, operationId: crypto.randomUUID() };
}

export function failureOf(status: number, code?: string): Failure {
  if (status === 401 || status === 403 || code === "actor_changed")
    return "access";
  if (status === 409 && code === "duplicate_day") return "duplicateDay";
  if (status === 409 && code === "duplicate_metric") return "duplicateMetric";
  if (status === 409 && code === "metric_limit") return "metricLimit";
  if (status === 404 || status === 409) return "conflict";
  if (status === 400 || status === 413) return "invalid";
  if (status === 429) return "busy";
  return "unconfirmed";
}
