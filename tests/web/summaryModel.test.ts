import { expect, it } from "vitest";
import type { WorkoutSession, WorkoutSet } from "@enix/api-client";
import { planSnapshot } from "../../apps/web/app/programs/schedule";
import { freshSet, startData } from "../../apps/web/app/training/model";
import { workoutSummary } from "../../apps/web/app/training/summaryModel";
import { example } from "../fixtures/engine";

const { program, item } = example();
const id = () => crypto.randomUUID();

function row(patch: Partial<WorkoutSet> = {}): WorkoutSet {
  return { ...freshSet(), done: true, weight: 50, reps: 8, ...patch };
}

function add(session: WorkoutSession, sets: WorkoutSet[], load = "total") {
  const entry = { id: id(), exerciseId: id(), group: 0, notes: "", sets };
  session.data.entries.push(entry);
  session.snapshots.push({
    entryId: entry.id,
    exerciseId: entry.exerciseId,
    version: 1,
    equipment: ["barbell", "bench"],
    primary: ["chest"],
    secondary: [],
    load,
    ru: "Жим",
    en: "Press",
  });
  return entry;
}

function completed(day: number, sets = [row()]): WorkoutSession {
  const start = Date.UTC(2026, 11, day);
  const session: WorkoutSession = {
    id: id(),
    revision: 3,
    unit: "kg",
    timeZone: "UTC",
    status: "completed",
    startedAt: new Date(start).toISOString(),
    finishedAt: new Date(start + 1800000).toISOString(),
    pausedAt: null,
    pausedMs: 20000,
    repeatedFrom: null,
    data: startData("A"),
    snapshots: [],
  };
  const entry = add(session, sets);
  entry.exerciseId = session.snapshots[0]!.exerciseId = item.exerciseId;
  return session;
}

function planned(day: number) {
  const session = completed(
    day,
    item.sets.map((goal) => row({ id: goal.id })),
  );
  session.plan = planSnapshot(program, { ...program.next!, id: id() });
  session.data.entries[0]!.id = session.snapshots[0]!.entryId = item.id;
  return session;
}

it("R03 · counts marked rows and all missed rows, excluding warmup and pauses from work", () => {
  const session = completed(2, [
    row({ kind: "warmup" }),
    row({ weight: 0.1, reps: 3 }),
    row({ done: false, skipped: true }),
    row({ done: false }),
  ]);
  const result = workoutSummary(session, []);
  expect(result).toMatchObject({
    done: 2,
    skipped: 2,
    durationMs: 1780000,
    volumes: [{ load: "total", unit: "kg", work: 0.3, workSets: 1, reps: 3 }],
    change: null,
    reason: "noHistory",
  });
  const warmup = completed(1, [row({ kind: "warmup" })]);
  expect(workoutSummary(warmup, [])).toMatchObject({
    done: 1,
    volumes: [],
    reason: "noWork",
  });
});

it("R03 · keeps native volume groups, segment precision, one dumbbell and zero distinct from unknown", () => {
  const session = completed(2, [
    row({
      structure: "drop",
      weight: null,
      reps: null,
      segments: [
        { weight: 10.125, reps: 4, pauseSeconds: 0 },
        { weight: 7.5, reps: 3, pauseSeconds: 10 },
      ],
    }),
  ]);
  session.unit = "lb";
  add(session, [row({ weight: 0.01, reps: 3 })]);
  add(session, [row({ weight: 12.5 })], "perDumbbell");
  add(session, [row({ weight: 0 })], "added");
  add(session, [row({ weight: 10 })], "assisted");
  add(
    session,
    [
      row({ weight: null }),
      row({
        weight: null,
        reps: null,
        durationSeconds: 90,
        distanceMeters: 12.345,
      }),
    ],
    "bodyweight",
  );
  expect(workoutSummary(session, []).volumes).toMatchObject([
    { load: "added", unit: "lb", work: 0, reps: 8 },
    { load: "assisted", unit: "lb", work: null, reps: 8 },
    {
      load: "bodyweight",
      unit: "none",
      work: null,
      reps: 8,
      durationSeconds: 90,
      distanceMeters: 12.345,
    },
    { load: "perDumbbell", unit: "lb", work: 100, reps: 8 },
    { load: "total", unit: "lb", work: 63.03, reps: 10, workSets: 2 },
  ]);
});

it("R03 · does not invent a duration for imports or count an unfinished session", () => {
  const current = completed(2);
  for (const importSource of ["liftosaur", "fitnotes"] as const) {
    expect(
      workoutSummary({ ...current, importSource }, []).durationMs,
    ).toBeNull();
  }
  for (const invalid of [
    ...(["active", "paused", "discarded"] as const).map((status) => ({
      ...current,
      status,
    })),
    { ...current, finishedAt: null },
    { ...current, finishedAt: "invalid" },
  ]) {
    expect(workoutSummary(invalid, [completed(1)])).toEqual({
      done: 0,
      skipped: 0,
      volumes: [],
      change: null,
      durationMs: null,
      reason: "unfinished",
    });
  }
});

it.each([
  [52.5, 8, "weight", 2.5],
  [49.999, 8, "weight", -0.001],
  [50, 9, "reps", 1],
  [50, 8, "reps", 0],
  [50, 7, "reps", -1],
] as const)(
  "R03 · same row at %s × %s produces the signed delta",
  (weight, reps, metric, value) => {
    const previous = completed(1);
    const fact = row({ weight, reps });
    const current = completed(2, [row({ kind: "warmup" }), fact]);
    expect(workoutSummary(current, [previous])).toMatchObject({
      change: {
        exercise: current.snapshots[0],
        setNumber: 2,
        setId: fact.id,
        weight,
        reps,
        metric,
        value,
        sourceId: previous.id,
        sourceStartedAt: previous.startedAt,
        sourceSetId: previous.data.entries[0]!.sets[0]!.id,
        previousWeight: 50,
        previousReps: 8,
      },
      reason: null,
    });
  },
);

it("R03 · picks the first meaningful change without cherry-picking an increase or mutating facts", () => {
  const previous = completed(1, [row(), row(), row()]);
  const current = completed(2, [row(), row({ reps: 7 }), row({ reps: 11 })]);
  const history = Object.freeze([previous, current]);
  const snapshot = structuredClone(history);
  expect(workoutSummary(current, history).change).toMatchObject({
    setNumber: 2,
    value: -1,
  });
  expect(history).toEqual(snapshot);
});

it("R03 · ignores later, overlapping, superseded and draft data", () => {
  const before = completed(1, [row({ reps: 6 })]);
  const current = completed(4);
  const draft = completed(3);
  const history: WorkoutSession[] = [
    completed(5),
    before,
    current,
    { ...draft, status: "active" },
    { ...completed(2), finishedAt: current.finishedAt },
    { ...before, revision: 1, data: draft.data, snapshots: draft.snapshots },
  ];
  expect(workoutSummary(current, history).change).toMatchObject({
    sourceId: before.id,
    value: 2,
  });
  expect(
    workoutSummary(current, [
      ...history,
      { ...before, revision: 4, status: "discarded" },
    ]).change,
  ).toBeNull();
});

it("R03 · a skipped row reserves its place and cannot be replaced by an older result", () => {
  const before = completed(2, [
    row({ done: false, skipped: true }),
    row({ reps: 6 }),
  ]);
  const current = completed(3);
  const history = [completed(1), before];
  expect(workoutSummary(current, history)).toMatchObject({
    change: null,
    reason: "notComparable",
  });
  current.data.entries[0]!.sets.push(row());
  expect(workoutSummary(current, history).change).toMatchObject({
    sourceId: before.id,
    setNumber: 2,
    value: 2,
  });
});

it("R03 · matches stable plan goals through reordered rows, ignores day B and duplicate occurrences", () => {
  const before = planned(1);
  const other = planned(2);
  other.plan!.day.id = id();
  const current = planned(3);
  for (const session of [before, current]) {
    add(session, [row({ reps: 42 })]).exerciseId = item.exerciseId;
    session.snapshots[1]!.exerciseId = item.exerciseId;
  }
  const actual = before.data.entries[0]!.sets;
  actual[0]!.reps = 7;
  actual.reverse();
  before.data.entries.reverse();
  expect(workoutSummary(current, [other, before]).change).toMatchObject({
    sourceId: before.id,
    setId: item.sets[0]!.id,
    sourceSetId: item.sets[0]!.id,
    value: 1,
  });
  expect(workoutSummary(current, [other]).change).toBeNull();
});

it("R03 · compares actual reps at fixed assistance or bodyweight, never treats assistance as lifted mass", () => {
  for (const load of ["bodyweight", "assisted"]) {
    const weight = load === "bodyweight" ? null : 10;
    const previous = completed(1, [row({ weight, reps: 6 })]);
    const current = completed(2, [row({ weight })]);
    previous.snapshots[0]!.load = current.snapshots[0]!.load = load;
    expect(workoutSummary(current, [previous]).change).toMatchObject({
      metric: "reps",
      value: 2,
      weight,
    });
    previous.data.entries[0]!.sets[0]!.weight = 15;
    previous.data.entries[0]!.sets[0]!.reps = 8;
    expect(workoutSummary(current, [previous]).change).toBeNull();
  }
});

it("R03 · rejects a deload, replaced goal or unmatched additional row at a planned position", () => {
  const previous = planned(1);
  const current = planned(2);
  const sets = previous.data.entries[0]!.sets;
  sets[1]!.done = false;
  sets.push(row({ reps: 12 }));
  previous.plan!.deload = true;
  expect(workoutSummary(current, [previous]).change).toBeNull();
  previous.plan!.deload = false;
  previous.plan!.day.items[0]!.sets[0]!.id = id();
  expect(workoutSummary(current, [previous]).change).toBeNull();
});

it("R03 · rejects ambiguous sources, unit and setup mismatches and mixed changes", () => {
  const current = completed(2);
  const before = completed(1);
  const duplicate = completed(1);
  add(duplicate, [row()]).exerciseId = item.exerciseId;
  duplicate.snapshots[1]!.exerciseId = item.exerciseId;
  const snapshot = before.snapshots[0]!;
  for (const sources of [
    [before, completed(1)],
    [duplicate],
    [{ ...before, unit: "lb" }],
    [{ ...before, snapshots: [] }],
    ...[
      { load: "perDumbbell" },
      { version: 2 },
      { equipment: ["machine"] },
    ].map((patch) => [{ ...before, snapshots: [{ ...snapshot, ...patch }] }]),
    [completed(1, [row({ side: "right" })])],
    [completed(1, [row({ durationSeconds: 10 })])],
    [completed(1, [row({ weight: null })])],
    [planned(1)],
  ]) {
    expect(workoutSummary(current, sources)).toMatchObject({
      change: null,
      reason: "notComparable",
    });
  }
  expect(
    workoutSummary(current, [completed(1, [row({ weight: 40, reps: 7 })])]),
  ).toMatchObject({
    change: null,
    reason: "mixedChange",
  });
});
