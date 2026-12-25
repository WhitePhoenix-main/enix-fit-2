import { describe, expect, it } from "vitest";
import type { Profile, ProgramView, Library, PlanSlot } from "@enix/api-client";
import {
  template,
  hasTemplate,
  editablePreview,
  exampleKeys,
  examples,
  plannedStart,
  editCommand,
  targetLabel,
} from "../../apps/web/app/programs/model";
import { compilePlan, draftOf } from "../../apps/web/app/programs/builderModel";
import { enqueue, snapshot, Changed } from "../../apps/web/app/offline/queue";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { command } from "../../apps/web/app/training/model";

const profile: Profile = {
  id: crypto.randomUUID(),
  email: "alex@example.invalid",
  displayName: "Alex",
  locale: "ru",
  theme: "dark",
  timeZone: "Asia/Irkutsk",
  unit: "kg",
  onboarded: true,
};
const library: Library = {
  userId: profile.id,
  exercises: catalog.map((e) => ({ ...e, custom: false })),
  gyms: [],
  notes: [],
};
function program(): ProgramView {
  const plan = template(profile, library, "cycle");
  const block = plan.blocks[0]!;
  block.weeks[0] = { deload: true, weightDeltaPct: -20 };
  const day = block.days[0]!;
  Object.assign(day.items[0]!.sets[0]!, { weight: 62.5, rir: 2, rpe: 8 });
  const next: PlanSlot = {
    id: crypto.randomUUID(),
    ordinal: 1,
    week: 1,
    blockId: block.id,
    dayId: day.id,
    sessionId: null,
    date: null,
    originalDate: null,
    status: "pending",
  };
  return {
    id: crypto.randomUUID(),
    revision: 1,
    version: 1,
    next,
    slots: [next],
    plan,
  };
}
const base = (view: ProgramView) =>
  snapshot(
    profile,
    library,
    { userId: profile.id, history: [], active: null },
    { userId: profile.id, programs: [view] },
  );
describe("program handoff", () => {
  it("keeps all four examples and offers a three-day Free cycle with a press, two kinds of pull and legs", () => {
    expect(exampleKeys).toEqual(
      expect.arrayContaining([
        "body",
        "barbell",
        "cycle",
        "dumbbells",
        "threeDays",
      ]),
    );
    const key = exampleKeys.find((key) => String(key) === "threeDays")!;
    expect(hasTemplate(library, key)).toBe(true);
    const old = {
      ...library,
      exercises: library.exercises.filter((x) => x.media !== "dumbbellRow"),
    };
    expect(hasTemplate(old, key)).toBe(false);
    expect(
      hasTemplate(
        {
          ...old,
          exercises: [
            ...old.exercises,
            { ...library.exercises[0]!, custom: true, media: "dumbbellRow" },
          ],
        },
        key,
      ),
    ).toBe(false);
    const sample = template(profile, library, key);
    expect(sample.mode).toBe("floating");
    const days = sample.blocks[0]!.days;
    expect(days).toHaveLength(3);
    const all = days.flatMap((day) => day.items);
    const ids = all.map((item) => item.exerciseId);
    expect(
      library.exercises
        .filter((x) => ids.includes(x.id))
        .map((x) => x.movement),
    ).toEqual(
      expect.arrayContaining([
        "squat",
        "hinge",
        "horizontalPush",
        "horizontalPull",
        "verticalPull",
      ]),
    );
    expect(all.every((item) => item.strategy === "manual")).toBe(true);
    expect(days[0]!.items[0]!.sets.map((g) => [g.repsMin, g.repsMax])).toEqual([
      [6, 8],
      [6, 8],
    ]);
  });
  it.each(["cycle", "barbell", "dumbbells"] as const)(
    "includes a row and hip hinge for %s without more equipment",
    (kind) => {
      const movements = template(
        profile,
        library,
        kind,
      ).blocks[0]!.days.flatMap((day) =>
        day.items.map(
          (item) => catalog.find((e) => e.id === item.exerciseId)!.movement,
        ),
      );
      expect(movements).toEqual(
        expect.arrayContaining(["horizontalPull", "hinge"]),
      );
    },
  );
  it.each(exampleKeys)(
    "keeps %s within the advertised equipment and passes builder validation",
    (kind) => {
      for (const locale of ["ru", "en"] as const) {
        const plan = template({ ...profile, locale }, library, kind);
        expect(compilePlan(draftOf(plan, locale), catalog, [])).toEqual({
          issues: [],
          value: plan,
        });
        const gear = new Set<string>(["none", ...examples[kind].gear]);
        for (const day of plan.blocks[0]!.days) {
          expect(day.items.length).toBeGreaterThan(0);
          for (const item of day.items) {
            for (const id of [item.exerciseId, item.alternativeId]) {
              if (!id) continue;
              const exercise = library.exercises.find((e) => e.id === id)!;
              expect(exercise.equipment.every((key) => gear.has(key))).toBe(
                true,
              );
            }
            expect(item.sets.every((goal) => goal.weight === null)).toBe(true);
          }
        }
      }
    },
  );
  it("allocates fresh identifiers only on handoff of newly generated plans", () => {
    const original = program(),
      snapshot = structuredClone(original.plan);
    const ids = (p: typeof snapshot) =>
      p.blocks.flatMap((b) => [
        b.id,
        ...b.days.flatMap((d) => [
          d.id,
          ...d.items.flatMap((x) => [x.id, ...x.sets.map((s) => s.id)]),
        ]),
      ]);
    const a = editablePreview(snapshot, null),
      b = editablePreview(snapshot, null);
    const all = [...ids(a), ...ids(b), ...ids(snapshot)];
    expect(new Set(all).size).toBe(all.length);
    expect(a.blocks[0]!.days[0]!.items[0]!.exerciseId).toBe(
      snapshot.blocks[0]!.days[0]!.items[0]!.exerciseId,
    );
    const next = editablePreview(snapshot, original);
    expect(next).toEqual(original.plan);
    next.blocks[0]!.days[0]!.items[0]!.sets[0]!.weight = 123;
    expect(original.plan).toEqual(snapshot);
    expect(editCommand(original, "publish", next).baseRevision).toBe(
      original.revision,
    );
  });
  it("copies editable templates with new identifiers and uses only available movements", () => {
    const a = template(profile, library, "body"),
      b = template(profile, library, "body");
    expect(a.blocks[0]!.days.map((d) => d.weekday)).toEqual([1, 4]);
    expect(a.blocks[0]!.days[0]!.items[0]!.id).not.toBe(
      b.blocks[0]!.days[0]!.items[0]!.id,
    );
    expect(
      template(profile, { ...library, exercises: [] }, "cycle").blocks[0]!
        .days[0]!.items,
    ).toEqual([]);
    expect(template(profile, library, "blank").name).toBe("");
  });
  it("starts at the minimum with no feedback or marks and uses the frozen unit", () => {
    const p = program();
    const cmd = plannedStart({ ...profile, unit: "lb", timeZone: "UTC" }, p);
    const target = p.plan.blocks[0]!.days[0]!.items[0]!.sets[0]!;
    expect(cmd).toMatchObject({
      baseRevision: 0,
      unit: "kg",
      timeZone: profile.timeZone,
      plan: { programId: p.id, slotId: p.next!.id },
    });
    expect(cmd.data.entries[0]!.sets[0]).toMatchObject({
      id: target.id,
      done: false,
      weight: 50,
      reps: 8,
      rir: null,
      rpe: null,
    });
    expect(targetLabel(target, "kg", "ru")).toBe(
      "62,5 кг × 8–12 · RIR 2 · RPE 8",
    );
    expect(targetLabel(target, "lb", "en")).toBe(
      "62.5 lb × 8–12 · RIR 2 · RPE 8",
    );
    expect(target.weight).toBe(62.5);
  });
  it("keeps plan metadata across queued edits, and prevents a second start of a completed slot", () => {
    const p = program(),
      start = plannedStart(profile, p);
    const opened = enqueue(base(p), start);
    const entry = start.data.entries[0]!;
    const completed = {
      ...start.data,
      entries: [
        { ...entry, sets: [{ ...entry.sets[0]!, done: true, reps: 11 }] },
      ],
    };
    const result = enqueue(
      opened.next,
      command(profile, "finish", completed, opened.session),
    );
    expect(result.session.plan).toMatchObject({
      deload: true,
      week: 1,
      weightDeltaPct: -20,
      reference: { version: 1 },
    });
    expect(result.session.plan?.day.items[0]?.sets[0]).toMatchObject({
      repsMin: 8,
      rir: 2,
    });
    expect(result.session.plan?.exercises?.[0]?.ru).toBe("Жим штанги лёжа");
    expect(result.next.log.history[0]?.data.entries[0]?.sets[0]?.reps).toBe(11);
    expect(() => enqueue(result.next, plannedStart(profile, p))).toThrow(
      Changed,
    );
  });
  it("rejects stale starts, mixed ownership and inactive slots", () => {
    const p = program(),
      cmd = plannedStart(profile, p);
    expect(() => enqueue(base({ ...p, version: 2 }), cmd)).toThrow(Changed);
    expect(() => plannedStart(profile, { ...p, next: null })).toThrow();
    expect(() =>
      snapshot(profile, library, base(p).log, {
        userId: "stranger",
        programs: [],
      }),
    ).toThrow();
  });
  it("uses the current revision for copy and a new operation for every intentional change", () => {
    const p = program(),
      a = editCommand(p, "copy"),
      b = editCommand(p, "copy");
    expect(a).toMatchObject({
      baseRevision: p.revision,
      programId: p.id,
      plan: null,
    });
    expect(a.operationId).not.toBe(b.operationId);
    expect(editCommand(null, "publish", p.plan)).toMatchObject({
      programId: null,
      baseRevision: 0,
      plan: p.plan,
    });
  });
});
