import type {
  Exercise,
  Profile,
  WorkoutSession,
  WorkoutEntry,
  WorkoutSet,
  WorkoutData,
  WorkoutCommand,
} from "@enix/api-client";
export type Action =
  "start" | "save" | "finish" | "pause" | "resume" | "discard" | "revise";
const uuid = () => crypto.randomUUID();

export function freshSet(): WorkoutSet {
  return {
    id: uuid(),
    done: false,
    weight: null,
    reps: null,
    durationSeconds: null,
    distanceMeters: null,
    rir: null,
    rpe: null,
    kind: "work",
    role: "normal",
    side: "both",
    amrap: false,
    structure: "regular",
    notes: "",
    segments: [],
  };
}

export function asDraft(set: WorkoutSet): WorkoutSet {
  return {
    ...set,
    id: uuid(),
    segments: set.segments.map((s) => ({ ...s })),
    done: false,
    rir: null,
    rpe: null,
    notes: "",
  };
}

// The server orders by finish time. A historical edit must never pick a
// later result (or a session still in progress at the time) as its hint.
export function earlierWorkouts(
  history: readonly WorkoutSession[],
  current: Pick<WorkoutSession, "id" | "startedAt">,
) {
  const start = Date.parse(current.startedAt);
  return history
    .filter(
      (row) =>
        row.status === "completed" &&
        row.id !== current.id &&
        row.finishedAt !== null &&
        Date.parse(row.startedAt) < start &&
        Date.parse(row.finishedAt) <= start,
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

export function previous(
  history: WorkoutSession[],
  exerciseId: string,
  unit: string,
) {
  for (const session of history) {
    if (session.unit !== unit) continue;
    const entry = session.data.entries.find(
      (e) => e.exerciseId === exerciseId && e.sets.some((s) => s.done),
    );
    if (entry) return entry.sets.filter((s) => s.done);
  }
  return [];
}
export function freshEntry(
  exercise: Exercise,
  history: WorkoutSession[],
  unit: string,
): WorkoutEntry {
  const last = previous(history, exercise.id, unit);
  return {
    id: uuid(),
    exerciseId: exercise.id,
    group: 0,
    notes: "",
    sets: [last.length ? asDraft(last[0]!) : freshSet()],
  };
}
export function startData(title: string, source?: WorkoutSession): WorkoutData {
  return {
    title,
    notes: "",
    restUntil: null,
    restLeftMs: 0,
    entries: source
      ? source.data.entries.map((e) => ({
          ...e,
          id: uuid(),
          notes: "",
          sets: e.sets.map(asDraft),
        }))
      : [],
  };
}

export function command(
  profile: Profile,
  action: Action,
  data: WorkoutData,
  existing?: WorkoutSession,
  repeat?: WorkoutSession,
): WorkoutCommand {
  return {
    sessionId: existing?.id ?? uuid(),
    operationId: uuid(),
    baseRevision: existing?.revision ?? 0,
    action,
    timeZone: existing?.timeZone ?? profile.timeZone,
    unit: existing?.unit ?? repeat?.unit ?? profile.unit,
    repeatedFrom: existing?.repeatedFrom ?? repeat?.id ?? null,
    data,
  };
}

export function stats(data: WorkoutData) {
  const sets = data.entries.flatMap((e) => e.sets);
  const done = sets.filter((s) => s.done).length;
  return { done, count: sets.length, left: sets.length - done };
}
export function elapsed(session: WorkoutSession, now: number) {
  const end = session.finishedAt ?? session.pausedAt;
  return Math.max(
    0,
    (end ? Date.parse(end) : now) -
      Date.parse(session.startedAt) -
      session.pausedMs,
  );
}
export function restTime(data: WorkoutData, now: number) {
  return Math.max(
    0,
    data.restUntil ? Date.parse(data.restUntil) - now : data.restLeftMs,
  );
}
export function rest(
  data: WorkoutData,
  delay: number,
  now = Date.now(),
): WorkoutData {
  return {
    ...data,
    restUntil:
      delay > 0
        ? new Date(now + Math.min(delay, 86400000)).toISOString()
        : null,
    restLeftMs: 0,
  };
}
export function switchClock(session: WorkoutSession, now = Date.now()) {
  const { data } = session;
  return session.status === "paused"
    ? rest(data, data.restLeftMs, now)
    : { ...data, restLeftMs: restTime(data, now), restUntil: null };
}
export function asClock(ms: number, roundUp = false) {
  const seconds = Math.max(
    0,
    roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000),
  );
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  return (
    (h ? h + ":" : "") +
    pad(Math.floor(seconds / 60) % 60) +
    ":" +
    pad(seconds % 60)
  );
}
export function moveEntry(entries: WorkoutEntry[], id: string, delta: 1 | -1) {
  const from = entries.findIndex((e) => e.id === id);
  const to = from + delta;
  if (!entries[to] || from < 0) return entries;
  const next = [...entries];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function updateEntry(
  data: WorkoutData,
  entry: WorkoutEntry,
): WorkoutData {
  return {
    ...data,
    entries: data.entries.map((e) => (e.id === entry.id ? entry : e)),
  };
}
