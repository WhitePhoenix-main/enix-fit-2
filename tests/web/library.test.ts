import { describe, expect, it } from "vitest";
import { libraryText } from "@enix/i18n";
import type { Exercise, Gym } from "@enix/api-client";
import {
  empty,
  matches,
  weightSeries,
} from "../../apps/web/app/library/search";
import cards from "../../backend/Modules/Exercises/Content/exercises.json";
const exercises: Exercise[] = cards.map((e) => ({ ...e, custom: false }));
const gyms: Gym[] = [
  {
    id: "room",
    name: "Дом",
    items: [{ equipment: "dumbbell", unit: "kg", weights: [2.5] }],
  },
];
describe("exercise search", () => {
  it.each([
    [
      "barbellRow",
      "horizontalPull",
      "total",
      "barbell",
      "штанги в наклоне",
      "barbell row",
    ],
    [
      "dumbbellRow",
      "horizontalPull",
      "perDumbbell",
      "dumbbell",
      "гантелей в наклоне",
      "dumbbell row",
    ],
    [
      "latPulldown",
      "verticalPull",
      "total",
      "cable",
      "верхнего блока",
      "lat pulldown",
    ],
    [
      "pullup",
      "verticalPull",
      "bodyweight",
      "pullupBar",
      "подтягивания",
      "pull-up",
    ],
    [
      "romanianDeadlift",
      "hinge",
      "total",
      "barbell",
      "румынская тяга со штангой",
      "barbell romanian",
    ],
    [
      "dumbbellRdl",
      "hinge",
      "perDumbbell",
      "dumbbell",
      "румынская тяга с гантелями",
      "dumbbell romanian",
    ],
  ])(
    "finds %s by both names with compatible inventory and a specific alternative",
    (media, movement, load, equipment, ru, en) => {
      for (const query of [ru, en]) {
        const matchesList = matches(exercises, [], {
          ...empty,
          query,
          equipment,
        });
        expect(matchesList).toHaveLength(1);
        const source = matchesList[0]!;
        expect(source).toMatchObject({ media, movement, load, custom: false });
        expect(source.alternatives.length).toBeGreaterThan(0);
        expect(
          source.alternatives.map(
            (id) => exercises.find((e) => e.id === id)!.movement,
          ),
        ).toEqual([movement]);
        expect(source.ru.steps.length).toBeGreaterThanOrEqual(3);
        expect(source.en.steps.length).toBe(source.ru.steps.length);
        expect(new URL(source.source).protocol).toBe("https:");
      }
    },
  );
  it("supports either language, ё, word order and separators", () => {
    for (const query of ["ЛЕЖА штанги", "BARBELL bench", "жим лёжа штанги"]) {
      expect(
        matches(exercises, [], { ...empty, query }).map((e) => e.media),
      ).toEqual(["bench"]);
    }
    expect(matches(exercises, [], { ...empty, query: "push up" })).toHaveLength(
      2,
    );
  });
  it("requires the whole inventory but includes unweighted exercises", () => {
    const results = matches(exercises, gyms, { ...empty, gym: "room" }).map(
      (e) => e.media,
    );
    expect(results).toContain("squat");
    expect(results).toContain("dumbbellCurl");
    expect(results).not.toContain("dumbbellBench");
  });
  it("intersects primary or secondary muscle with equipment and ownership", () => {
    expect(
      matches(exercises, [], {
        ...empty,
        muscle: "triceps",
        equipment: "barbell",
      }).map((e) => e.media),
    ).toEqual(["bench"]);
    expect(matches(exercises, [], { ...empty, mine: true })).toHaveLength(0);
  });
  it("only references translated keys and reciprocal alternatives", () => {
    for (const e of exercises) {
      for (const t of Object.values(libraryText)) {
        for (const muscle of [...e.primary, ...e.secondary])
          expect(t.muscles).toHaveProperty(muscle);
        for (const eq of e.equipment)
          expect(t.equipmentNames).toHaveProperty(eq);
        expect(t.loads).toHaveProperty(e.load);
        expect(t.movements).toHaveProperty(e.movement);
      }
      for (const id of e.alternatives)
        expect(
          exercises.find((item) => item.id === id)?.alternatives,
        ).toContain(e.id);
    }
  });
});
describe("equipment series", () => {
  it("preserves explicit precision", () => {
    expect(weightSeries(" 20 7,5; 2.125 0.001 ")).toEqual([
      0.001, 2.125, 7.5, 20,
    ]);
    expect(weightSeries("")).toEqual([]);
  });
  it("rejects malformed, duplicate and oversized series", () => {
    for (const input of [
      "7.500 7,5",
      "5 0",
      "1e2",
      "-5",
      "1,2222",
      "2..5",
      "1.5,2.5",
      "100000",
      Array.from({ length: 61 }, (_, i) => i + 1).join(" "),
    ])
      expect(weightSeries(input)).toBeNull();
  });
});
