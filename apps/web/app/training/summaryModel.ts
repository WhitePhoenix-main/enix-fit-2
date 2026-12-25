import type {
  ExerciseSnapshot,
  VolumeRow,
  WorkoutSession,
  WorkoutSet,
} from "@enix/api-client";
import { earlierWorkouts, elapsed, previousMatch } from "./model";

export type SummaryVolume = Pick<
  VolumeRow,
  | "load"
  | "unit"
  | "work"
  | "workSets"
  | "reps"
  | "durationSeconds"
  | "distanceMeters"
>;

export type SummaryChange = {
  exercise: ExerciseSnapshot;
  setId: string;
  setNumber: number;
  sourceId: string;
  sourceStartedAt: string;
  sourceSetId: string;
  metric: "weight" | "reps";
  value: number;
  weight: number | null;
  reps: number;
  previousWeight: number | null;
  previousReps: number;
};

type Comparison =
  | { change: SummaryChange; reason: null }
  | {
      change: null;
      reason:
        "unfinished" | "noWork" | "noHistory" | "notComparable" | "mixedChange";
    };

export type WorkoutSummary = Comparison & {
  done: number;
  skipped: number;
  durationMs: number | null;
  volumes: SummaryVolume[];
};

const external = new Set(["total", "perDumbbell", "added"]);
const thousandths = (n: number) => Math.round(n * 1000);

function completed(session: WorkoutSession) {
  return (
    session.status === "completed" &&
    session.finishedAt !== null &&
    Date.parse(session.finishedAt) >= Date.parse(session.startedAt)
  );
}

function earlierFacts(
  history: readonly WorkoutSession[],
  session: WorkoutSession,
) {
  // Apply a revision or a cancellation before filtering on completion.
  const latest = new Map<string, WorkoutSession>();
  for (const source of history) {
    const existing = latest.get(source.id);
    if (!existing || source.revision > existing.revision)
      latest.set(source.id, source);
  }
  return earlierWorkouts([...latest.values()].filter(completed), session);
}

// Keep mass and distance in thousandths until the final totals, the precision
// of the training contract. One compound row contributes all its segments once.
function accumulate(
  volumes: Map<string, SummaryVolume>,
  load: string,
  unit: string,
  set: WorkoutSet,
) {
  let volume = volumes.get(load);
  if (!volume) {
    volume = {
      load,
      unit: load === "bodyweight" ? "none" : unit,
      work: null,
      workSets: 0,
      reps: 0,
      durationSeconds: 0,
      distanceMeters: 0,
    };
    volumes.set(load, volume);
  }
  volume.workSets++;
  if (set.structure === "regular") {
    volume.durationSeconds += set.durationSeconds ?? 0;
    volume.distanceMeters += thousandths(set.distanceMeters ?? 0);
  }
  for (const part of set.structure === "regular" ? [set] : set.segments) {
    if (part.reps === null) continue;
    volume.reps += part.reps;
    if (external.has(load) && part.weight !== null)
      volume.work = (volume.work ?? 0) + thousandths(part.weight) * part.reps;
  }
}

function simple(
  set: WorkoutSet | undefined,
  load: string,
): set is WorkoutSet & { reps: number } {
  return (
    !!set?.done &&
    !set.skipped &&
    set.kind === "work" &&
    set.structure === "regular" &&
    !set.amrap &&
    set.role === "normal" &&
    !set.segments.length &&
    set.durationSeconds === null &&
    set.distanceMeters === null &&
    set.reps !== null &&
    Number.isInteger(set.reps) &&
    set.reps > 0 &&
    (load === "bodyweight"
      ? set.weight === null
      : set.weight !== null && Number.isFinite(set.weight) && set.weight >= 0)
  );
}

function comparison(
  session: WorkoutSession,
  history: readonly WorkoutSession[],
): Comparison {
  const earlier = earlierFacts(history, session);
  if (!earlier.length) return { change: null, reason: "noHistory" };
  let equal: SummaryChange | null = null;
  let mixed = false;
  for (const entry of session.data.entries) {
    const match = previousMatch(earlier, session, entry);
    if (!match) continue;
    const { source, prior, rows, item, priorItem, exercise } = match;
    if (
      prior.group !== entry.group ||
      session.plan?.deload ||
      source.plan?.deload
    )
      continue;
    if (!session.plan && source.plan && session.repeatedFrom !== source.id)
      continue;
    for (const [index, set] of entry.sets.entries()) {
      const { load } = exercise;
      const last = rows[index];
      if (!simple(set, load) || !simple(last, load)) continue;
      // Pre-fill hints can use another program. A result about a plan
      // position must instead refer to the very same day, item and goal.
      if (session.plan) {
        if (
          set.id !== last.id ||
          !item?.sets.some(
            (goal) => goal.id === set.id && goal.kind === "work",
          ) ||
          !priorItem?.sets.some(
            (goal) => goal.id === last.id && goal.kind === "work",
          )
        )
          continue;
      }

      let metric: SummaryChange["metric"] = "reps";
      let value = set.reps - last.reps;
      if (set.weight !== last.weight) {
        if (!external.has(load) || set.weight === null || last.weight === null)
          continue;
        if (value !== 0) {
          mixed = true;
          continue;
        }
        metric = "weight";
        value = (thousandths(set.weight) - thousandths(last.weight)) / 1000;
      }
      const change: SummaryChange = {
        exercise,
        setId: set.id,
        setNumber: index + 1,
        sourceId: source.id,
        sourceStartedAt: source.startedAt,
        sourceSetId: last.id,
        metric,
        value,
        weight: set.weight,
        reps: set.reps,
        previousWeight: last.weight,
        previousReps: last.reps,
      };
      // Prefer the first change in journal order, regardless of its sign.
      // Keep the first equal pair as a fallback if nothing changed.
      if (value !== 0) return { change, reason: null };
      equal ??= change;
    }
  }
  if (equal) return { change: equal, reason: null };
  return { change: null, reason: mixed ? "mixedChange" : "notComparable" };
}

export function workoutSummary(
  session: WorkoutSession,
  history: readonly WorkoutSession[],
): WorkoutSummary {
  if (!completed(session)) {
    return {
      done: 0,
      skipped: 0,
      durationMs: null,
      volumes: [],
      change: null,
      reason: "unfinished",
    };
  }
  const totals = new Map<string, SummaryVolume>();
  let done = 0,
    skipped = 0;
  let hasWork = false;
  for (const entry of session.data.entries) {
    const exercise = session.snapshots.find(
      (s) => s.entryId === entry.id && s.exerciseId === entry.exerciseId,
    );
    for (const set of entry.sets) {
      if (!set.done || set.skipped) {
        skipped++;
        continue;
      }
      done++;
      if (set.kind !== "work") continue;
      hasWork = true;
      if (exercise) accumulate(totals, exercise.load, session.unit, set);
    }
  }
  const volumes = [...totals.values()]
    .sort((a, b) => a.load.localeCompare(b.load, "en"))
    .map((row) => ({
      ...row,
      work: row.work === null ? null : row.work / 1000,
      distanceMeters: row.distanceMeters / 1000,
    }));
  const durationMs =
    session.importSource === "fitnotes" || session.importSource === "liftosaur"
      ? null
      : elapsed(session, 0);
  const result: Comparison = hasWork
    ? comparison(session, history)
    : { change: null, reason: "noWork" };
  return { done, skipped, durationMs, volumes, ...result };
}
