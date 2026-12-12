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
