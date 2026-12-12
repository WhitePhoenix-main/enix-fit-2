import { expect, test } from "vitest";
import type { ProgramPlan } from "@enix/api-client";
import {
  compilePlan,
  draftOf,
  freshItem,
  freshGoal,
  newDay,
  move,
  replaceExercise,
  setMode,
  strategies,
  type Draft,
  type DraftGoal,
} from "../../apps/web/app/programs/builderModel";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

const bench = catalog.find((row) => row.media === "bench")!;
const dumbbells = catalog.find((row) => row.media === "dumbbellBench")!;
const pushup = catalog.find((row) => row.media === "pushup")!;
const muscles = ["chest", "triceps", "frontDelts", "biceps"];
const validate = (draft: Draft) => compilePlan(draft, catalog, muscles);
function source(): ProgramPlan {
  return {
    name: "Upper",
    mode: "floating",
    unit: "lb",
    startOn: "2026-03-08",
    timeZone: "America/Los_Angeles",
    blocks: [
      {
        id: crypto.randomUUID(),
        name: "First",
        priorities: ["chest"],
        weeks: [
          { weightDeltaPct: 0, deload: false },
          { weightDeltaPct: -15, deload: true },
        ],
        days: [
          {
            id: crypto.randomUUID(),
            name: "A",
            weekday: null,
            items: [
              {
                id: crypto.randomUUID(),
                exerciseId: bench.id,
                alternativeId: dumbbells.id,
                strategy: "double",
                group: 2,
                restSeconds: 100,
                sets: [
                  {
                    id: crypto.randomUUID(),
                    kind: "work",
                    weight: 20.25,
                    repsMin: 8,
                    repsMax: 10,
                    rir: 1.5,
                    rpe: 9,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}
function fixture() {
  const plan = source();
  const draft = draftOf(plan, "ru");
  const block = draft.blocks[0]!;
  const day = block.days[0]!;
  const item = day.items[0]!;
  const goal = item.sets[0]!;
  return { plan, draft, block, day, item, goal };
}

test("P01 · valid plans round-trip in both locales without mutating the source", () => {
  const { plan, draft, block, goal } = fixture();
  expect(goal.weight).toBe("20,25");
  expect(goal.rir).toBe("1,5");
  expect(validate(draft)).toEqual({ value: plan, issues: [] });
  expect(validate(draftOf(plan, "en")).value).toEqual(plan);
  goal.weight = "0";
  block.priorities.push("biceps");
  expect(plan.blocks[0]!.priorities).toEqual(["chest"]);
  expect(plan.blocks[0]!.days[0]!.items[0]!.sets[0]!.weight).toBe(20.25);
});

test("P01 · accept both separators, optional empty measurements and independent RIR/RPE", () => {
  const { draft, item, goal } = fixture();
  Object.assign(goal, {
    weight: "49999,999",
    repsMin: "1",
    repsMax: "999",
    rir: "0",
    rpe: "9.5",
  });
  item.sets.push({ ...freshGoal(), kind: "warmup" });
  item.sets.push({ ...freshGoal(goal), weight: ".5", rir: "10", rpe: "1" });
  const goals = validate(draft).value!.blocks[0]!.days[0]!.items[0]!.sets;
  expect(goals[0]).toMatchObject({
    weight: 49999.999,
    repsMin: 1,
    repsMax: 999,
    rir: 0,
    rpe: 9.5,
  });
  expect(goals[1]).toMatchObject({
    kind: "warmup",
    weight: null,
    rir: null,
    rpe: null,
  });
  expect(goals[2]).toMatchObject({ weight: 0.5, rir: 10, rpe: 1 });
  expect(new Set(goals.map((row) => row.id)).size).toBe(3);
});

test.each<[keyof DraftGoal, string]>([
  ["repsMin", ""],
  ["repsMin", "0"],
  ["repsMax", "1000"],
  ["repsMax", "2"],
  ["repsMin", "7.5"],
  ["weight", "-1"],
  ["weight", "1.2345"],
  ["weight", "1e2"],
  ["weight", "50000"],
  ["weight", "1,2.3"],
  ["rpe", "0"],
  ["rir", "1.25"],
  ["rir", "10.5"],
])(
  "P01 · reject invalid %s value %s at the specific day and field",
  (key, bad) => {
    const { draft, block, day, goal } = fixture();
    Object.assign(goal, { [key]: bad });
    const result = validate(draft);
    expect(result.value).toBeNull();
    expect(result.issues[0]).toMatchObject({
      key: goal.id + "." + key,
      dayId: day.id,
      blockId: block.id,
    });
  },
);

test("P01 · changing load type clears weight, alternatives must be accessible and different", () => {
  const { draft, day, item } = fixture();
  expect(replaceExercise(item, bench, dumbbells).alternativeId).toBeNull();
  day.items[0] = replaceExercise(item, bench, pushup);
  expect(day.items[0].sets[0]!.weight).toBe("");
  expect(validate(draft).value).not.toBeNull();
  day.items[0].sets[0]!.weight = "0";
  expect(validate(draft).issues[0]?.code).toBe("weight");
  day.items[0] = { ...item, alternativeId: bench.id };
  expect(validate(draft).issues[0]?.code).toBe("alternative");
  day.items[0].alternativeId = crypto.randomUUID();
  expect(validate(draft).issues[0]?.code).toBe("alternative");
  day.items[0] = freshItem(crypto.randomUUID());
  expect(validate(draft).issues[0]?.code).toBe("exercise");
});

test("P01 · all seven strategies, a group and repeated movements are allowed", () => {
  const { draft, day } = fixture();
  day.items = strategies.map((strategy) => ({
    ...freshItem(bench.id),
    strategy,
    group: 12,
    restSeconds: "3600",
  }));
  expect(validate(draft).issues).toEqual([]);
  day.items[0]!.strategy = "autopilot";
  day.items[1]!.group = 13;
  day.items[2]!.restSeconds = "1.5";
  day.items[3]!.restSeconds = "3601";
  expect(validate(draft).issues.map((row) => row.code)).toEqual([
    "structure",
    "structure",
    "rest",
    "rest",
  ]);
});

test("P02 · four floating days stay independent after copying, moving and editing", () => {
  const { draft, block, day, item, goal } = fixture();
  for (const name of ["B", "C", "D"])
    block.days.push(newDay(draft, block.days, name, day));
  const copy = block.days[3]!;
  expect(copy.id).not.toBe(day.id);
  expect(copy.items[0]!.id).not.toBe(item.id);
  expect(copy.items[0]!.sets[0]!.id).not.toBe(goal.id);
  copy.items[0]!.sets[0]!.weight = "30";
  expect(goal.weight).toBe("20,25");
  block.days = move(block.days, 3, -1);
  const days = validate(draft).value!.blocks[0]!.days;
  expect(days.map((row) => row.name)).toEqual(["A", "B", "D", "C"]);
  expect(days.every((row) => row.weekday === null)).toBe(true);
});

test("P03 · start with the civil weekday, avoid duplicates and preserve fixed choices across toggles", () => {
  const { draft } = fixture();
  const fixed = setMode(draft, "fixed");
  const { days } = fixed.blocks[0]!;
  for (let n = 1; n < 7; n++)
    days.push(newDay(fixed, days, String(n), days[0]));
  expect(days.map((row) => row.weekday)).toEqual([7, 1, 2, 3, 4, 5, 6]);
  [days[0]!.weekday, days[1]!.weekday] = [1, 7];
  const floating = setMode(fixed, "floating");
  expect(
    validate(floating).value!.blocks[0]!.days.every(
      (day) => day.weekday === null,
    ),
  ).toBe(true);
  expect(setMode(floating, "fixed")).toEqual(fixed);
  days[2]!.weekday = 1;
  expect(validate(fixed).issues[0]?.code).toBe("weekday");
});

test("P04 · independent deload labels, signed percentages and unique muscle priorities", () => {
  const { draft, block } = fixture();
  block.priorities = muscles.slice(0, 3);
  block.weeks = [
    { weightDeltaPct: "+100", deload: false },
    { weightDeltaPct: "−100", deload: true },
  ];
  expect(validate(draft).value!.blocks[0]!.weeks).toEqual([
    { weightDeltaPct: 100, deload: false },
    { weightDeltaPct: -100, deload: true },
  ]);
  for (const bad of ["", "-101", "101", "1,5", "20%"]) {
    block.weeks[1]!.weightDeltaPct = bad;
    expect(validate(draft).issues[0]?.code).toBe("delta");
  }
  block.weeks[1]!.weightDeltaPct = "0";
  for (const bad of [muscles, ["chest", "chest"], ["other"]]) {
    block.priorities = bad;
    expect(validate(draft).value).toBeNull();
  }
});

test("program names, date bounds, time zone and nested IDs are validated before publication", () => {
  const { draft, block, day, item, goal } = fixture();
  for (const date of ["1970-01-01", "2024-02-29", "9998-01-01"]) {
    draft.startOn = date;
    expect(validate(draft).issues).toEqual([]);
  }
  for (const date of ["", "1969-12-31", "2025-02-29", "9998-01-02"]) {
    draft.startOn = date;
    expect(validate(draft).issues[0]?.code).toBe("date");
  }
  draft.startOn = "2024-02-29";
  draft.name = " ";
  block.name = "a".repeat(65);
  day.name = "x\ny";
  goal.id = item.id.toUpperCase();
  draft.timeZone = "Mars/Olympus";
  expect(validate(draft).issues.map((row) => row.code)).toEqual([
    "name",
    "structure",
    "name",
    "name",
    "structure",
  ]);
});

test("empty, oversized or incomplete plans cannot be submitted", () => {
  const { draft, block, day, item } = fixture();
  for (const [object, key, upper] of [
    [draft, "blocks", 6],
    [block, "days", 7],
    [block, "weeks", 12],
    [day, "items", 12],
    [item, "sets", 12],
  ] as const) {
    const saved = Reflect.get(object, key) as unknown[];
    Reflect.set(object, key, []);
    expect(validate(draft).value).toBeNull();
    Reflect.set(object, key, Array(upper + 1).fill(saved[0]));
    expect(validate(draft).value).toBeNull();
    Reflect.set(object, key, saved);
  }
  expect(validate(draft).issues).toEqual([]);
});
