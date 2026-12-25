import { strengthText, type Locale } from "@enix/i18n";
import { number, unitName, type Metric, type Sample } from "./selectors";

// The chart and summary share dailyPeaks: one non-null value per local date,
// sorted chronologically, for one immutable exercise variant and one unit.
export function strengthTrend(peaks: readonly Sample[]) {
  const first = peaks[0];
  const last = peaks.at(-1);
  if (!first || !last) return null;
  if (first.date === last.date) return { first, last: null, change: null };
  return { first, last, change: last.value - first.value };
}

export function strengthValue(
  value: number,
  metric: Metric,
  unit: string,
  lang: Locale,
  signed = false,
) {
  const digits = number(Math.abs(value), lang);
  const suffix =
    metric === "reps"
      ? strengthText[lang][Math.abs(value) === 1 ? "rep" : "reps"]
      : unitName(unit, lang);
  const sign = digits === "0" ? "" : value < 0 ? "−" : signed ? "+" : "";
  return [sign + digits, suffix].filter(Boolean).join(" ");
}
