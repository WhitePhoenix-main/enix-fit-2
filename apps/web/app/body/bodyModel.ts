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

// One international pound = 0.45359237 kg, one inch = 2.54 cm.
const sizes = { kg: 100_000_000, lb: 45_359_237, cm: 100, in: 254, percent: 1 };
function sizeIn(unit: Unit, target: Unit) {
  if (
    unit !== target &&
    !(
      (unit === "kg" || unit === "lb") &&
      (target === "kg" || target === "lb")
    ) &&
    !((unit === "cm" || unit === "in") && (target === "cm" || target === "in"))
  )
    throw new RangeError("Incompatible measurement units");
  return sizes[unit];
}
export function comparable({ unit, value }: Measure, target: Unit) {
  return unit === target
    ? value
    : (value * sizeIn(unit, target)) / sizes[target];
}
export function number(value: number, lang: Locale) {
  return value.toLocaleString(lang, { maximumFractionDigits: 4 });
}

type Precision = "summary" | "history" | "detail";

// Body entries and goals are numeric(7,3). Recover their integer thousandths
// before changing units. The chart, editor and commands never read this text.
function sourceSteps({ value, unit }: Measure, target: Unit) {
  const thousandths = Math.round(value * 1000);
  return BigInt(thousandths) * BigInt(sizeIn(unit, target));
}

function displayReading(
  amount: bigint,
  target: Unit,
  lang: Locale,
  precision: Precision,
  delta: boolean,
) {
  // Subtract before dividing. Conversion to kg can need all eleven decimals.
  const places = { summary: 1, history: 4, detail: 11 }[precision];
  const scale = 10n ** BigInt(places);
  const divisor = BigInt(sizes[target]) * 1000n;
  const scaled = (amount < 0n ? -amount : amount) * scale;
  const rounded = (scaled + divisor / 2n) / divisor;
  const tiny = amount !== 0n && rounded === 0n;
  const shown = tiny ? 1n : rounded;
  const whole = (shown / scale).toLocaleString(lang);
  const fraction = (shown % scale)
    .toString()
    .padStart(places, "0")
    .replace(/0+$/, "");
  const value =
    whole + (fraction ? (lang === "ru" ? "," : ".") + fraction : "");
  const sign = !delta || amount === 0n ? "" : amount > 0n ? "+" : "−";
  const direction = !delta ? "" : amount > 0n ? "↑ " : "↓ ";
  const approximate = precision === "detail" && scaled % divisor !== 0n;
  const prefix = tiny ? direction + "< " : (approximate ? "≈ " : "") + sign;
  const t = bodyText[lang];
  const unit = delta && target === "percent" ? t.points : t.units[target];
  return prefix + value + " " + unit;
}
export function measureText(
  m: Measure,
  lang: Locale,
  target = m.unit,
  precision: Precision = "history",
) {
  return displayReading(sourceSteps(m, target), target, lang, precision, false);
}
export function difference(
  a: Measure,
  b: Measure,
  target: Unit,
  lang: Locale,
  precision: Precision = "history",
) {
  const delta = sourceSteps(a, target) - sourceSteps(b, target);
  return displayReading(delta, target, lang, precision, true);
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

// Match the four decimal places used by the chart labels.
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
