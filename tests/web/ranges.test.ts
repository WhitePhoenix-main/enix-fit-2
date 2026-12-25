import { it, expect, describe } from "vitest";
import {
  preset,
  rangeState,
  datePair,
  periods,
  singlePeriod,
} from "../../apps/web/app/analytics/ranges";
describe("calendar days in the report", () => {
  it.each(periods)("uses two consecutive civil periods of %i days", (n) => {
    for (const to of ["2024-01-01", "2024-03-10", "2024-11-03", "2024-02-29"]) {
      const ranges = preset(to, n);
      expect(rangeState(ranges)).toEqual({
        valid: true,
        overlap: false,
        different: false,
      });
      expect(Date.parse(ranges.from) - Date.parse(ranges.compareTo)).toBe(
        86400000,
      );
      expect(Date.parse(to) - Date.parse(ranges.compareFrom)).toBe(
        (n * 2 - 1) * 86400000,
      );
    }
  });
  it("accepts 366 inclusive dates and reports unequal or intersecting periods", () => {
    const range = {
      from: "2024-01-01",
      to: "2024-12-31",
      compareFrom: "2024-12-31",
      compareTo: "2024-12-31",
    };
    expect(rangeState(range)).toEqual({
      valid: true,
      overlap: true,
      different: true,
    });
    expect(rangeState({ ...range, to: "2025-01-01" }).valid).toBe(false);
    expect(rangeState({ ...range, compareTo: "2025-12-31" }).valid).toBe(true);
    expect(rangeState({ ...range, compareTo: "2026-01-01" }).valid).toBe(false);
  });
  it.each([
    "",
    "1969-12-31",
    "9999-01-01",
    "2025-02-29",
    "2024-04-31",
    "0001-01-01",
    "2024-1-2",
    "2024-05-01T10:00:00Z",
    "2025-04-02",
  ])("rejects malformed or reversed %s", (from) => {
    expect(rangeState({ ...preset("2025-04-01", 28), from }).valid).toBe(false);
  });
  it.each([
    ["2024-02-29", "2024-03-03", "2024-02-25", "2024-02-28"],
    ["1970-01-01", "1970-01-07", "1970-01-08", "1970-01-14"],
    ["2026-01-01", "2026-01-01", "2025-12-31", "2025-12-31"],
    ["2024-01-01", "2024-12-31", "2022-12-31", "2023-12-31"],
  ] as const)(
    "retains custom Free dates starting %s on a Pro upgrade",
    (from, to, compareFrom, compareTo) => {
      const dates = singlePeriod({ from, to });
      expect(dates).toEqual({ from, to, compareFrom, compareTo });
      expect(rangeState(dates)).toEqual({
        valid: true,
        overlap: false,
        different: false,
      });
    },
  );
  it("does not shift midnight to local time", () => {
    expect(datePair("en", "2024-01-01", "2024-01-01")).toBe("Jan 1, 2024");
    expect(datePair("ru", "2024-01-01", "2024-02-01")).toMatch(/янв.*фев/);
  });
});
