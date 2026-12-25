import { describe, expect, it, vi } from "vitest";
import { homeTarget } from "../../apps/web/app/account/homeTarget";
import { acceptedOnly, forNext } from "../../apps/web/app/engine/adjustments";
import { enqueue, snapshot } from "../../apps/web/app/offline/queue";
import { plannedStart } from "../../apps/web/app/programs/model";
import { command } from "../../apps/web/app/training/model";
import { example } from "../fixtures/engine";

type Scenario = ReturnType<typeof example>;

// Use the same startup and completion projections as a prepared device.
function complete({ profile, program, library }: Scenario, day = "01") {
  const view = structuredClone(program);
  view.next!.id = crypto.randomUUID();
  const userId = profile.id;
  const local = snapshot(
    profile,
    library,
    { userId, history: [], active: null },
    { userId, programs: [view], primaryRevision: 0 },
  );
  const opened = enqueue(
    local,
    plannedStart(profile, view),
    `2026-12-${day}T08:00:00Z`,
  );
  const data = structuredClone(opened.session.data);
  for (const set of data.entries[0]!.sets) {
    set.done = true;
    set.reps = set.kind === "work" ? 8 : 10;
  }
  return enqueue(
    opened.next,
    command(profile, "finish", data, opened.session),
    `2026-12-${day}T08:45:00Z`,
  ).session;
}

function accept({ program, engine, card }: Scenario) {
  card.decision = "accepted";
  card.acceptedWeight = 52.5;
  return forNext(program, acceptedOnly(engine));
}

describe("R01 · first target on the home screen", () => {
  it("uses the first working target and keeps the accepted change separate from the plan and the record", () => {
    const scene = example();
    const { item, program, library } = scene;
    item.sets.unshift({
      ...item.sets[0]!,
      id: crypto.randomUUID(),
      kind: "warmup",
      weight: 20,
      repsMin: 10,
      repsMax: 10,
    });
    const history = [complete(scene)];
    const accepted = accept(scene);
    const before = structuredClone({ program, library, accepted, history });
    const uuid = vi.spyOn(crypto, "randomUUID");
    const result = homeTarget(program, library, accepted, history, "ru");
    const allocated = uuid.mock.calls.length;
    uuid.mockRestore();
    expect(allocated).toBe(0);
    expect(result).toEqual({
      name: "Жим штанги лёжа",
      goal: "52,5 кг · 2 × 6",
      original: "50 кг · 2 × 6–8",
      previous: "50 кг · 2 × 8",
      load: null,
    });
    expect(homeTarget(program, library, [], history, "en")).toEqual({
      name: "Barbell bench press",
      goal: "50 kg · 2 × 6–8",
      original: null,
      previous: "50 kg · 2 × 8",
      load: null,
    });
    expect({ program, library, accepted, history }).toEqual(before);
  });

  it("reports actual reps in order, never shifting a later set into a missed first slot", () => {
    const scene = example();
    const { program, library } = scene;
    const last = complete(scene);
    const sets = last.data.entries[0]!.sets;
    const read = () => homeTarget(program, library, [], [last], "ru")?.previous;
    sets[1]!.reps = 7;
    expect(read()).toBe("50 кг · 8 / 7");
    sets.reverse();
    expect(read()).toBe("50 кг · 8 / 7");
    sets[1]!.done = false;
    expect(read()).toBeNull();
  });

  it("links to the correct day and latest compatible snapshot even when history is unordered", () => {
    const scene = example();
    const { program, library } = scene;
    const older = complete(scene);
    const recent = complete(scene, "05");
    recent.data.entries[0]!.sets.forEach((s) => (s.weight = 55));
    const otherDay = complete(scene, "08");
    otherDay.plan!.day.id = crypto.randomUUID();
    const history = [older, otherDay, recent];
    expect(homeTarget(program, library, [], history, "en")?.previous).toBe(
      "55 kg · 2 × 8",
    );
    expect(history[0]).toBe(older);
    expect(
      homeTarget(program, library, [], [otherDay], "en")?.previous,
    ).toBeNull();
    recent.snapshots[0]!.load = "perDumbbell";
    expect(
      homeTarget(program, library, [], history, "en")?.previous,
    ).toBeNull();
    older.unit = "lb";
    expect(
      homeTarget(program, library, [], [older], "en")?.previous,
    ).toBeNull();
  });

  it("uses the effective week and the coach's already adjusted goals only once", () => {
    const scene = example();
    const { program, library } = scene;
    const accepted = accept(scene);
    const block = program.plan.blocks[0]!;
    block.weeks.push({ weightDeltaPct: -20, deload: true });
    program.next!.week = 2;
    expect(homeTarget(program, library, accepted, [], "ru")).toMatchObject({
      goal: "40 кг · 2 × 6–8",
      original: null,
      previous: null,
    });
    program.next!.coachDay = structuredClone(block.days[0]!);
    for (const goal of program.next!.coachDay.items[0]!.sets)
      goal.weight = 42.5;
    expect(homeTarget(program, library, [], [], "ru")?.goal).toBe(
      "42,5 кг · 2 × 6–8",
    );
  });

  it("keeps the original units and per-dumbbell weight across both locales", () => {
    const scene = example("en");
    const { item, program, library } = scene;
    item.exerciseId = library.exercises.find(
      (e) => e.media === "dumbbellBench",
    )!.id;
    item.alternativeId = null;
    for (const set of item.sets) set.weight = 22.125;
    const history = [complete(scene)];
    expect(homeTarget(program, library, [], history, "en")).toMatchObject({
      name: "Dumbbell bench press",
      load: "Per dumbbell",
      goal: "22.125 lb · 2 × 6–8",
      previous: "22.125 lb · 2 × 8",
    });
    expect(homeTarget(program, library, [], history, "ru")).toMatchObject({
      load: "Вес одной гантели",
      goal: "22,125 lb · 2 × 6–8",
    });
  });

  it("uses a real duration and distance without inventing reps or weight", () => {
    const scene = example();
    const { item, program, library } = scene;
    item.exerciseId = library.exercises.find((e) => e.media === "pushup")!.id;
    item.alternativeId = null;
    for (const set of item.sets) set.weight = null;
    const last = complete(scene);
    Object.assign(last.data.entries[0]!.sets[0]!, {
      reps: null,
      durationSeconds: 45,
      distanceMeters: 12.5,
    });
    expect(homeTarget(program, library, [], [last], "ru")).toMatchObject({
      goal: "2 × 6–8 повт.",
      load: "Собственный вес",
      previous: "45 с · 12,5 м",
    });
  });

  it("limits the preview to the first group in the first position and labels a warmup-only day", () => {
    const scene = example();
    const { program, library, item } = scene;
    const target = accept(scene)[0]!;
    const day = program.plan.blocks[0]!.days[0]!;
    day.items.push({
      ...item,
      id: crypto.randomUUID(),
      sets: item.sets.map((g) => ({ ...g, id: crypto.randomUUID() })),
    });
    expect(homeTarget(program, library, [], [], "ru")?.goal).toBe(
      "50 кг · 2 × 6–8",
    );
    item.sets[1]!.weight = 45;
    expect(homeTarget(program, library, [], [], "ru")?.goal).toBe(
      "50 кг × 6–8",
    );
    for (const set of item.sets) set.kind = "warmup";
    expect(
      homeTarget(program, library, [{ ...target, reps: [] }], [], "en")?.goal,
    ).toBe("Warm-up · 50 kg × 6–8");
  });

  it("distinguishes no weight from zero and labels a counterweight", () => {
    const { program, library, item } = example();
    const lift = library.exercises.find((e) => e.id === item.exerciseId)!;
    lift.load = "assisted";
    for (const goal of item.sets) goal.weight = 0;
    expect(homeTarget(program, library, [], [], "ru")).toMatchObject({
      load: "Вес противовеса",
      goal: "0 кг · 2 × 6–8",
      previous: null,
    });
    for (const goal of item.sets) goal.weight = null;
    expect(homeTarget(program, library, [], [], "en")).toMatchObject({
      load: "Counterweight",
      goal: "2 × 6–8 reps",
      previous: null,
    });
    item.sets.length = 1;
    Object.assign(item.sets[0]!, { repsMin: 1, repsMax: 1 });
    expect(homeTarget(program, library, [], [], "en")?.goal).toBe("1 rep");
  });

  it("does not substitute an unrelated, duplicate or incomplete decision", () => {
    const scene = example();
    const { program, library } = scene;
    const target = accept(scene)[0]!;
    for (const invalid of [
      [{ ...target, itemId: crypto.randomUUID() }],
      [{ ...target, reps: [7] }],
      [{ ...target, reps: [4, 7] }],
      [target, target],
    ]) {
      expect(homeTarget(program, library, invalid, [], "ru")).toMatchObject({
        goal: "50 кг · 2 × 6–8",
        original: null,
      });
    }
    expect(
      homeTarget(
        program,
        library,
        [{ ...target, weight: 50, reps: [8, 7] }],
        [],
        "ru",
      ),
    ).toMatchObject({
      goal: "50 кг · 8 / 7",
      original: "50 кг · 2 × 6–8",
    });
  });

  it("returns no goal for inactive slots or missing schedule, library and goal data", () => {
    const { program, library, item } = example();
    const slot = program.next!;
    for (const next of [
      null,
      { ...slot, week: 47 },
      { ...slot, status: "started" as const },
    ]) {
      expect(
        homeTarget({ ...program, next }, library, [], [], "ru"),
      ).toBeNull();
    }
    expect(
      homeTarget(program, { ...library, exercises: [] }, [], [], "ru"),
    ).toBeNull();
    item.sets.length = 0;
    expect(homeTarget(program, library, [], [], "ru")).toBeNull();
  });
});
