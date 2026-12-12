import type { WorkoutSession, WorkoutSet } from "@enix/api-client";
import { workoutText, type Locale } from "@enix/i18n";
import { asClock, elapsed, stats } from "./model";

const pad = (n: number) => String(n).padStart(2, "0");

// Keep the civil day of the start, even after travel or a change to the profile.
export function localStart(instant: Date, timeZone: string) {
  const options = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  } as const;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  } catch (error) {
    // The browser may have an older time zone database than the server.
    if (!(error instanceof RangeError)) throw error;
    timeZone = "UTC";
    format = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  }
  const fields = format.formatToParts(instant);
  const part = (key: string) =>
    fields.find((field) => field.type === key)!.value;
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
    timeZone,
  };
}

// Calendar keys are civil YYYY-MM or YYYY-MM-DD values. Use UTC only for arithmetic.
export function shiftMonth(month: string, delta: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function monthGrid(month: string) {
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  );
  const days = Array.from(
    { length: last.getUTCDate() },
    (_, i) => `${month}-${pad(i + 1)}`,
  );
  return { days, offset };
}

export function historyRows(history: readonly WorkoutSession[]) {
  return history
    .filter((session) => session.status === "completed")
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, 50)
    .map((session) => {
      const { done, left } = stats(session.data);
      const start = localStart(new Date(session.startedAt), session.timeZone);
      const dateOnly = session.importSource === "fitnotes";
      return {
        session,
        ...start,
        time: dateOnly ? null : start.time,
        duration:
          session.finishedAt &&
          !dateOnly &&
          session.importSource !== "liftosaur"
            ? asClock(elapsed(session, Date.parse(session.finishedAt)))
            : null,
        done,
        skipped: left,
      };
    });
}

export type HistoryRow = ReturnType<typeof historyRows>[number];

export function setResult(
  set: WorkoutSet,
  unit: string,
  locale: Locale,
  view: "history" | "conflict" = "history",
) {
  if (!set.done && view !== "conflict") return [];
  const t = workoutText[locale];
  const mass = unit === "kg" ? t.kg : t.lb;
  const measure = (value: number, label: string) =>
    `${value.toLocaleString(locale)} ${label}`;
  function lift(weight: number | null, reps: number | null) {
    if (weight == null)
      return reps == null
        ? ""
        : measure(reps, locale === "en" && reps === 1 ? "rep" : t.reps);
    const load = measure(weight, mass);
    return reps == null ? load : `${load} × ${reps}`;
  }
  if (set.segments.length) {
    return set.segments.map((part) => {
      const work = lift(part.weight, part.reps);
      return part.pauseSeconds
        ? `${t.pause} ${measure(part.pauseSeconds, t.seconds)} → ${work}`
        : work;
    });
  }
  const result = [
    lift(set.weight, set.reps),
    set.durationSeconds != null && measure(set.durationSeconds, t.seconds),
    set.distanceMeters != null && measure(set.distanceMeters, t.meters),
  ].filter(Boolean);
  return result.length ? [result.join(" · ")] : [];
}

export function setLabels(
  set: WorkoutSet,
  locale: Locale,
  view: "history" | "conflict" = "history",
) {
  const t = workoutText[locale];
  const labels = [
    set.kind === "warmup" ? t.warmup : locale === "ru" ? "Рабочий" : "Working",
  ];
  if (set.role === "top") labels.push(t.top);
  if (set.role === "backoff") labels.push(t.backoff);
  if (set.side === "left") labels.push(t.leftSide);
  if (set.side === "right") labels.push(t.right);
  if (set.amrap) labels.push("AMRAP");
  if (set.structure === "drop") labels.push(t.drop);
  if (set.structure === "restPause") labels.push(t.restPause);
  if (set.structure === "myo") labels.push(t.myo);
  if ((set.done || view === "conflict") && set.rir != null)
    labels.push(`RIR ${set.rir.toLocaleString(locale)}`);
  if ((set.done || view === "conflict") && set.rpe != null)
    labels.push(`RPE ${set.rpe.toLocaleString(locale)}`);
  return labels;
}
