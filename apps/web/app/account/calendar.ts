import type { Locale } from "@enix/i18n";

export function calendarAt(now: Date, locale: Locale, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(now);
  const part = (name: string) =>
    Number(parts.find((p) => p.type === name)?.value);
  // Use UTC arithmetic on the user's civil date, including during DST changes.
  const today = Date.UTC(part("year"), part("month") - 1, part("day"));
  const offset = (new Date(today).getUTCDay() + 6) % 7;
  const lang = locale === "ru" ? "ru-RU" : "en-US";
  const label = new Intl.DateTimeFormat(lang, {
    timeZone: "UTC",
    weekday: "short",
  });
  const date = new Intl.DateTimeFormat(lang, {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today + (i - offset) * 86400000);
    return {
      label: label.format(d),
      day: d.getUTCDate(),
      current: i === offset,
      date: d.toISOString().slice(0, 10),
    };
  });
  return { date, week };
}

export function timeZones(current: string) {
  const zones = Intl.supportedValuesOf("timeZone");
  return Array.from(new Set(["UTC", current, ...zones]));
}
