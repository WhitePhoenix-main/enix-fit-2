export type Ranges = {
  from: string;
  to: string;
  compareFrom: string;
  compareTo: string;
};
export const periods = [7, 28, 90] as const;
const dayMs = 86400000;
function shift(date: string, days: number) {
  return new Date(Date.parse(date + "T00:00:00Z") + dayMs * days)
    .toISOString()
    .slice(0, 10);
}
export function preset(today: string, length: number): Ranges {
  return {
    from: shift(today, 1 - length),
    to: today,
    compareFrom: shift(today, 1 - 2 * length),
    compareTo: shift(today, -length),
  };
}
export function rangeState(range: Ranges, comparison = true) {
  const { from, to } = range;
  const compareFrom = comparison ? range.compareFrom : from;
  const compareTo = comparison ? range.compareTo : to;
  const valid = [from, to, compareFrom, compareTo].every(
    (date) =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      date >= "1970-01-01" &&
      date <= "9998-12-31" &&
      Number.isFinite(Date.parse(date)) &&
      shift(date, 0) === date,
  );
  const a = Date.parse(to) - Date.parse(from),
    b = Date.parse(compareTo) - Date.parse(compareFrom);
  return {
    valid: valid && a >= 0 && a < 366 * dayMs && b >= 0 && b < 366 * dayMs,
    overlap: comparison && from <= compareTo && compareFrom <= to,
    different: a !== b,
  };
}
export function datePair(locale: "ru" | "en", from: string, to: string) {
  const fmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return from === to
    ? fmt.format(new Date(from))
    : fmt.formatRange(new Date(from), new Date(to));
}
