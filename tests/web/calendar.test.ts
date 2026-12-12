import { expect, test } from "vitest";
import { calendarAt, timeZones } from "../../apps/web/app/account/calendar";

test("the profile time zone determines the date and the start of the week", () => {
  const now = new Date("2026-12-13T16:01:00Z");
  const local = calendarAt(now, "ru", "Asia/Irkutsk");
  const utc = calendarAt(now, "en", "UTC");
  expect(local.week[0]).toMatchObject({ date: "2026-12-14", current: true });
  expect(utc.week[6]).toMatchObject({ date: "2026-12-13", current: true });
  expect(local.date).toContain("декабря");
  expect(utc.date).toContain("December");
});
test("date arithmetic crosses daylight saving time and year boundaries", () => {
  const zone = "America/New_York";
  const week = calendarAt(new Date("2026-03-08T07:15:00Z"), "en", zone).week;
  expect(week.map((day) => day.day)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  expect(
    calendarAt(new Date("2027-01-01T10:00:00Z"), "en", zone).week[0]?.date,
  ).toBe("2026-12-28");
  expect(timeZones("UTC").filter((s) => s === "UTC")).toHaveLength(1);
});
