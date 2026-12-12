import { describe, expect, it } from "vitest";
import type { PlanGoal, PlanSlot, ProgramView } from "@enix/api-client";
import {
  asOf,
  daysInWeek,
  hasCoachEdits,
  moveDateIssue,
  planSnapshot,
  slotActions,
  todayInZone,
} from "../../apps/web/app/programs/schedule";

function slot(changes: Partial<PlanSlot> = {}): PlanSlot {
  return {
    id: "a1",
    blockId: "one",
    dayId: "a",
    week: 1,
    ordinal: 1,
    date: "2028-02-28",
    originalDate: "2028-02-28",
    status: "pending",
    sessionId: null,
    ...changes,
  };
}
function program(weight: number | null = 10, delta = 0): ProgramView {
  const first = slot();
  const second = slot({
    id: "a2",
    week: 2,
    ordinal: 2,
    date: "2028-03-06",
    originalDate: "2028-03-06",
  });
  const work: PlanGoal = {
    id: "target",
    kind: "work",
    weight,
    repsMin: 6,
    repsMax: 10,
    rir: 0,
    rpe: 9.5,
  };
  return {
    id: "plan",
    revision: 9,
    version: 2,
    next: first,
    slots: [first, second],
    plan: {
      name: "Цикл",
      mode: "fixed",
      startOn: "2028-02-28",
      timeZone: "Asia/Irkutsk",
      unit: "lb",
      blocks: [
        {
          id: "one",
          name: "Блок",
          priorities: ["back"],
          weeks: [
            { weightDeltaPct: 0, deload: false },
            { weightDeltaPct: delta, deload: true },
          ],
          days: [
            {
              id: "a",
              name: "A",
              weekday: 1,
              items: [
                {
                  id: "press",
                  exerciseId: "exercise",
                  alternativeId: "replacement",
                  strategy: "double",
                  restSeconds: 90,
                  group: 1,
                  sets: [
                    { ...work, id: "warm", kind: "warmup", weight: 5 },
                    work,
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

describe("weekly goals", () => {
  it.each([
    [0.001, -50, 0.001],
    [0.001, -51, 0],
    [0.003, 50, 0.005],
    [29.005, 10, 31.906],
    [11.235, -10, 10.112],
    [49999.999, 100, 99999.998],
    [49999.999, -100, 0],
    [0, 100, 0],
    [null, 25, null],
  ] as const)(
    "rounds %s at %s%% to the nearest thousandth, ties up",
    (weight, delta, expected) => {
      const view = program(weight, delta);
      const value = planSnapshot(view, view.slots[1]!);
      expect(value.day.items[0]!.sets[1]!.weight).toBe(expected);
    },
  );
  it("uses the chosen week and version, applies each goal once, and detaches the snapshot", () => {
    const view = program(85, -20);
    const first = planSnapshot(view, view.next!);
    const second = planSnapshot(view, view.slots[1]!);
    expect(first.day.items[0]!.sets[1]!.weight).toBe(85);
    expect(second).toMatchObject({
      reference: { programId: view.id, slotId: "a2", version: 2 },
      programName: "Цикл",
      blockName: "Блок",
      week: 2,
      deload: true,
      weightDeltaPct: -20,
      day: {
        name: "A",
        items: [
          {
            strategy: "double",
            alternativeId: "replacement",
            restSeconds: 90,
            sets: [
              { id: "warm", kind: "warmup", weight: 4 },
              {
                id: "target",
                weight: 68,
                repsMin: 6,
                repsMax: 10,
                rir: 0,
                rpe: 9.5,
              },
            ],
          },
        ],
      },
    });
    expect(planSnapshot(view, view.slots[1]!)).toEqual(second);
    view.plan.blocks[0]!.days[0]!.items[0]!.sets[1]!.repsMin = 3;
    expect(second.day.items[0]!.sets[1]!.repsMin).toBe(6);
  });
  it("keeps an accepted edit local to its occurrence without reapplying a weekly delta", () => {
    const view = program(85, -20);
    const second = view.slots[1]!;
    const untouched = structuredClone(view.plan);
    second.coachDay = planSnapshot(view, second).day;
    const edited = second.coachDay.items[0]!.sets[1]!;
    edited.weight = 70;
    edited.repsMin = 7;
    const value = planSnapshot(view, second);
    expect(value.day.items[0]!.sets.map((g) => g.weight)).toEqual([4, 70]);
    expect(planSnapshot(view, view.next!).day.items[0]!.sets[1]!.weight).toBe(
      85,
    );
    expect(view.plan).toEqual(untouched);
    expect(hasCoachEdits(view)).toBe(true);
    edited.repsMin = 8;
    expect(value.day.items[0]!.sets[1]!.repsMin).toBe(7);
    second.status = "started";
    expect(hasCoachEdits(view)).toBe(false);
  });
  it("rejects a stale slot instead of silently using the first day", () => {
    for (const change of [
      { week: 0 },
      { week: 3 },
      { blockId: "missing" },
      { dayId: "missing" },
    ])
      expect(() => planSnapshot(program(), slot(change))).toThrow(RangeError);
  });
});

describe("cached schedule", () => {
  it("expires only yesterday's pending slots at local midnight without mutating the cache", () => {
    const view = program();
    const before = new Date("2028-02-28T15:59:59.999Z");
    const midnight = new Date("2028-02-28T16:00:00Z");
    expect(asOf(view, before)).toBe(view);
    const fresh = asOf(view, midnight);
    expect(fresh.slots[0]).toEqual({ ...view.slots[0], status: "skipped" });
    expect(fresh.next).toBe(view.slots[1]);
    expect(fresh.slots[1]).toBe(view.slots[1]);
    expect(fresh.plan).toBe(view.plan);
    expect(view.next?.status).toBe("pending");
    expect(asOf(fresh, midnight)).toBe(fresh);
    view.plan.timeZone = "America/New_York";
    expect(asOf(view, midnight)).toBe(view);
  });

  it("keeps an open session ahead of pending days and preserves explicit statuses", () => {
    const view = program();
    const skipped = slot({ id: "skip", date: "2028-02-25", status: "skipped" });
    const done = slot({ id: "done", date: "2028-02-26", status: "done" });
    const started = slot({
      id: "started",
      date: "2028-02-27",
      status: "started",
      sessionId: "session",
    });
    view.slots.unshift(skipped, done, started);
    view.next = started;
    const fresh = asOf(view, new Date("2028-03-01T10:00:00Z"));
    expect(fresh.next).toBe(started);
    expect(fresh.slots[0]).toBe(skipped);
    expect(fresh.slots[1]).toBe(done);
    expect(fresh.slots[2]).toBe(started);
    expect(fresh.slots[3]?.status).toBe("skipped");
    expect(fresh.slots[4]?.status).toBe("pending");
  });

  it("uses the moved date and returns no next slot after a long absence", () => {
    const view = program();
    view.slots[0]!.date = "2028-03-01";
    expect(asOf(view, new Date("2028-03-01T00:00:00Z"))).toBe(view);
    const fresh = asOf(view, new Date("2028-04-01T00:00:00Z"));
    expect(fresh.next).toBeNull();
    expect(fresh.slots.every((s) => s.status === "skipped")).toBe(true);
  });

  it("never advances a floating cycle by the clock", () => {
    const view = program();
    view.plan.mode = "floating";
    for (const day of view.slots) day.date = day.originalDate = null;
    expect(asOf(view, new Date("2028-04-01T00:00:00Z"))).toBe(view);
  });
});

describe("schedule", () => {
  const today = "2028-02-28";
  it("compares civil dates in the program zone across UTC midnight", () => {
    const now = new Date("2028-02-28T16:05:00Z");
    expect(todayInZone("Asia/Irkutsk", now)).toBe("2028-02-29");
    expect(todayInZone("America/New_York", now)).toBe(today);
  });
  it("orders moved days by date, breaking ties by ordinal, within their original week", () => {
    const view = program();
    const early = slot({ id: "early", ordinal: 4, date: "2028-02-27" });
    const same = slot({ id: "same", ordinal: 3 });
    view.slots.unshift(same, early, slot({ blockId: "other" }));
    expect(daysInWeek(view, "one", 1).map((s) => s.id)).toEqual([
      "early",
      "a1",
      "same",
    ]);
    expect(view.slots[0]).toBe(same);
  });
  it("allows moving and skipping future fixed days but starting only the next day", () => {
    const view = program();
    expect(slotActions(view, view.next!, today)).toEqual({
      start: true,
      move: true,
      skip: true,
    });
    expect(slotActions(view, view.slots[1]!, today)).toEqual({
      start: false,
      move: true,
      skip: true,
    });
    expect(slotActions(view, view.next!, "2028-02-29")).toMatchObject({
      move: false,
      skip: false,
    });
    for (const status of ["done", "skipped", "started"] as const) {
      expect(slotActions(view, slot({ status }), today)).toEqual({
        start: false,
        move: false,
        skip: false,
      });
    }
  });
  it("protects the current date, start date, today, calendar bounds and occupied dates", () => {
    const view = program();
    const issue = (date: string, now = today) =>
      moveDateIssue(view, view.slots[1]!, date, now);
    expect(issue("2028-02-29")).toBeNull();
    expect(issue("2028-02-30")).toBe("invalid");
    expect(issue("")).toBe("invalid");
    expect(issue("9998-01-02")).toBe("invalid");
    expect(issue("2028-03-06")).toBe("unchanged");
    expect(issue("2028-02-27", "2028-02-21")).toBe("tooEarly");
    expect(issue("2028-02-29", "2028-03-01")).toBe("tooEarly");
    expect(issue("2028-03-08", "2028-03-07")).toBe("unavailable");
    for (const status of ["pending", "started", "done"] as const) {
      view.slots[0]!.status = status;
      expect(issue(today)).toBe("occupied");
    }
    view.slots[0]!.status = "skipped";
    expect(issue(today)).toBeNull();
  });
  it("allows only the next floating day to be skipped and none to be moved", () => {
    const view = program();
    view.plan.mode = "floating";
    view.slots = view.slots.map((s) => ({
      ...s,
      date: null,
      originalDate: null,
    }));
    view.next = view.slots[0]!;
    expect(slotActions(view, view.next!, today)).toEqual({
      start: true,
      skip: true,
      move: false,
    });
    expect(slotActions(view, view.slots[1]!, today)).toEqual({
      start: false,
      skip: false,
      move: false,
    });
  });
});
