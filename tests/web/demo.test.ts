import { beforeEach, expect, test } from "vitest";
import {
  asKg,
  changeSet,
  duration,
  initialize,
  sessions,
  update,
  useDemo,
  weeks,
} from "../../apps/web/app/demo";
beforeEach(() => initialize(new URLSearchParams()));
test("the three directions share a session and metric conversion never changes storage", () => {
  changeSet(2, { kg: 82.5, done: true });
  update({ unit: "lb", concept: "pulse", lang: "en" });
  expect(useDemo.getState().sets[0]![2]).toEqual({
    kg: 82.5,
    done: true,
    reps: 8,
  });
  update({ unit: "kg", concept: "tempo" });
  expect(useDemo.getState().rest).toBe(120);
  expect(asKg(100, "lb")).toBeCloseTo(45.359237);
  expect(duration(78)).toBe("01:18");
});
test("demo uses the same latest weekly volume and no user data", () => {
  expect(weeks.at(-1)).toBe(sessions[0].kg + sessions[1].kg);
  expect(
    useDemo
      .getState()
      .sets.flat()
      .filter((x) => x.done),
  ).toHaveLength(2);
  initialize(new URLSearchParams("concept=constructor&screen=other&lang=xx"));
  expect(useDemo.getState()).toMatchObject({
    concept: "carbon",
    screen: "home",
    lang: "ru",
  });
});
