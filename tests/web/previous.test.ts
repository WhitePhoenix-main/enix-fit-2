import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { WorkoutSet, WorkoutSession } from "@enix/api-client";
import { Active } from "../../apps/web/app/training/Active";
import {
  additionalSet,
  freshEntry,
  freshSet,
  previous,
  startData,
} from "../../apps/web/app/training/model";
import { planSnapshot } from "../../apps/web/app/programs/schedule";
import { example } from "../fixtures/engine";

const { profile, library, program, item } = example();
const bench = library.exercises.find((e) => e.id === item.exerciseId)!;

function done(reps: number, patch: Partial<WorkoutSet> = {}): WorkoutSet {
  return { ...freshSet(), weight: 50, done: true, reps, ...patch };
}

function workout(sets: WorkoutSet[], active = false): WorkoutSession {
  const entry = {
    id: crypto.randomUUID(),
    exerciseId: bench.id,
    notes: "",
    group: 0,
    sets,
  };
  return {
    id: crypto.randomUUID(),
    unit: "kg",
    timeZone: "UTC",
    revision: 1,
    repeatedFrom: null,
    startedAt: active ? "2026-12-08T10:00:00Z" : "2026-12-01T10:00:00Z",
    finishedAt: active ? null : "2026-12-01T10:45:00Z",
    pausedAt: null,
    pausedMs: 0,
    status: active ? "active" : "completed",
    data: { ...startData("A"), entries: [entry] },
    snapshots: [
      {
        entryId: entry.id,
        exerciseId: bench.id,
        version: bench.version,
        load: bench.load,
        ru: bench.ru.name,
        en: bench.en.name,
        primary: bench.primary,
        secondary: bench.secondary,
        equipment: bench.equipment,
      },
    ],
  };
}

function column(session: WorkoutSession, ...history: WorkoutSession[]) {
  const html = renderToStaticMarkup(
    createElement(Active, {
      profile,
      session,
      history,
      busy: false,
      hasSyncStatus: false,
      blocked: false,
      send: async () => undefined,
      onClose: () => {},
    }),
  );
  return Array.from(
    html.matchAll(/data-previous="true">([^<]+)<\/span>/g),
    (match) => match[1],
  );
}

it("R00 · compares working sets even when only the previous session had a warmup", () => {
  const last = workout([
    done(10, { kind: "warmup", weight: 20 }),
    done(8),
    done(7),
  ]);
  const current = workout([freshSet(), freshSet()], true);
  expect(column(current, last)).toEqual(["50 кг × 8", "50 кг × 7"]);
});

it("R00 · a skipped set reserves its place without leaking the draft value", () => {
  const last = workout([done(8), done(7, { done: false }), done(6)]);
  const current = workout([freshSet(), freshSet(), freshSet()], true);
  expect(column(current, last)).toEqual(["50 кг × 8", "—", "50 кг × 6"]);
});

it("R00 · pairs each side and set type in its own order", () => {
  const last = workout([
    done(10, { side: "right" }),
    done(9, { side: "left" }),
    done(8, { role: "top" }),
    done(7, { side: "left" }),
    done(6, { role: "backoff" }),
    done(5, { amrap: true }),
    done(4),
  ]);
  const current = workout(
    [
      { ...freshSet(), side: "left" },
      { ...freshSet(), side: "left" },
      { ...freshSet(), side: "right" },
      freshSet(),
      { ...freshSet(), role: "top" },
      { ...freshSet(), structure: "drop" },
      { ...freshSet(), amrap: true },
      { ...freshSet(), role: "backoff" },
    ],
    true,
  );
  expect(
    previous([last], current, current.data.entries[0]!).map((s) => s?.reps),
  ).toEqual([9, 7, 10, 4, 8, undefined, 5, 6]);
});

function repeatEntry(session: WorkoutSession) {
  const other = workout([done(20)]);
  session.data.entries.push(other.data.entries[0]!);
  session.snapshots.push(other.snapshots[0]!);
}

it("R00 · without a reliable plan position a duplicate on either side is ambiguous", () => {
  const last = workout([done(8)]);
  const current = workout([freshSet()], true);
  const duplicate = structuredClone(last);
  repeatEntry(duplicate);
  expect(column(current, duplicate)).toEqual(["—"]);
  expect(freshEntry(bench, [duplicate], "kg").sets[0]!.weight).toBeNull();
  expect(
    freshEntry(bench, [last], "kg", current.data.entries).sets[0]!.weight,
  ).toBeNull();
  repeatEntry(current);
  expect(column(current, last)).toEqual(["—"]);
});

it("R00 · two equally recent matching records give no arbitrary suggestion", () => {
  const first = workout([done(8)]);
  const second = workout([done(3)]);
  const current = workout([freshSet()], true);
  expect(column(current, first, second)).toEqual(["—"]);
  expect(freshEntry(bench, [second, first], "kg").sets[0]!.weight).toBeNull();
});

function byPlan(active = false) {
  const row = workout(
    item.sets.map((goal, i) => ({
      ...(active ? freshSet() : done(8 - i)),
      id: goal.id,
    })),
    active,
  );
  row.plan = planSnapshot(program, {
    ...program.next!,
    id: crypto.randomUUID(),
  });
  row.data.entries[0]!.id = item.id;
  row.snapshots[0]!.entryId = item.id;
  return row;
}

it("R00 · a linked position wins over a newer day B or an extra occurrence", () => {
  const last = byPlan();
  const other = byPlan();
  other.startedAt = "2026-12-05T10:00:00Z";
  other.finishedAt = "2026-12-05T10:30:00Z";
  other.plan!.day.id = crypto.randomUUID();
  other.data.entries[0]!.sets[0]!.weight = 90;
  const current = byPlan(true);
  expect(column(current, other)).toEqual(["—", "—"]);
  repeatEntry(last);
  repeatEntry(current);
  last.data.entries.reverse();
  last.data.entries[1]!.sets.reverse();
  expect(column(current, last, other)).toEqual(["50 кг × 8", "50 кг × 7"]);
});

it("R00 · removed, skipped and changed goals cannot be replaced with extra sets", () => {
  const last = byPlan();
  const current = byPlan(true);
  const actual = last.data.entries[0]!.sets;
  actual[0]!.done = false;
  actual[1]!.side = "right";
  actual.push(done(4));
  current.data.entries[0]!.sets.unshift(freshSet());
  expect(column(current, last)).toEqual(["50 кг × 4", "—", "—"]);
  actual.shift();
  actual[0]!.side = "both";
  expect(column(current, last)).toEqual(["50 кг × 4", "—", "50 кг × 7"]);
});

it("R00 · a new draft after a warmup uses the next working result, without notes or effort", () => {
  const warmup = done(10, { kind: "warmup", weight: 20 });
  const first = done(8, { notes: "private", rir: 2, rpe: 8 });
  const last = workout([warmup, first, done(7)]);
  const current = workout([{ ...warmup, id: crypto.randomUUID() }], true);
  const entry = current.data.entries[0]!;
  const draft = additionalSet([last], current, entry);
  expect(draft).toMatchObject({
    done: false,
    kind: "work",
    weight: 50,
    reps: 8,
    notes: "",
    rir: null,
    rpe: null,
  });
  expect(draft.id).not.toBe(first.id);
  expect(freshEntry(bench, [last], "kg").sets[0]).toMatchObject({
    done: false,
    kind: "work",
    weight: 50,
    reps: 8,
  });
  entry.sets.push(draft);
  expect(additionalSet([last], current, entry)).toMatchObject({
    done: false,
    reps: 7,
  });
  expect(first).toMatchObject({ done: true, notes: "private", rir: 2, rpe: 8 });
});

it("R00 · an added row cannot consume the next result after a missed slot", () => {
  const last = workout([done(8), done(9, { done: false }), done(6)]);
  const current = workout([done(10, { weight: 55 })], true);
  const entry = current.data.entries[0]!;
  const added = additionalSet([last], current, entry);
  expect(added).toMatchObject({ done: false, weight: 55, reps: 10 });
  entry.sets.push(added);
  expect(column(current, last)).toEqual(["50 кг × 8", "—"]);
  expect(additionalSet([last], current, entry)).toMatchObject({
    done: false,
    reps: 6,
  });
});

it("R00 · uses revised facts and matching units, exercise versions, equipment and load only", () => {
  const last = workout([done(8)]);
  const current = workout([freshSet()], true);
  current.unit = "lb";
  expect(column(current, last)).toEqual(["—"]);
  last.unit = "lb";
  const fact = last.data.entries[0]!.sets[0]!;
  fact.weight = 110;
  expect(column(current, last)).toEqual(["110 lb × 8"]);
  last.revision++;
  fact.reps = 7;
  expect(column(current, last)).toEqual(["110 lb × 7"]);
  for (const patch of [
    { load: "bodyweight" },
    { version: 100 },
    { equipment: ["dumbbell"] },
  ]) {
    const changed = structuredClone(last);
    Object.assign(changed.snapshots[0]!, patch);
    expect(column(current, changed)).toEqual(["—"]);
    expect(freshEntry(bench, [changed], "lb").sets[0]!.weight).toBeNull();
  }
});
