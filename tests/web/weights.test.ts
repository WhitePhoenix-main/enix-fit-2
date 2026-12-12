import { test, expect } from "vitest";
import { toDisplayWeight } from "@enix/i18n";

test("rounds lb only for display and keeps exact SI conversion", () => {
  expect(toDisplayWeight(0.45359237, "lb")).toBe(1);
  expect(toDisplayWeight(80, "lb")).toBe(176.4);
  expect(toDisplayWeight(82.5, "kg")).toBe(82.5);
  expect(toDisplayWeight(0, "lb")).toBe(0);
});
