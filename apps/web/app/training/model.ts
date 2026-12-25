import type {
  Exercise,
  PlanItem,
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

export function freshSet(id: string = uuid()): WorkoutSet {
  return {
    id,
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
  const draft = { ...set };
  delete draft.skipped;
  return {
    ...draft,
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

function sameType(a: WorkoutSet, b: WorkoutSet) {
  return (
    a.kind === b.kind &&
    a.side === b.side &&
    a.role === b.role &&
    a.structure === b.structure &&
    a.amrap === b.amrap
  );
}

function snapshot(
  session: Pick<WorkoutSession, "snapshots">,
  entry: WorkoutEntry,
) {
  return session.snapshots.find(
    (s) => s.entryId === entry.id && s.exerciseId === entry.exerciseId,
  );
}

function pairRows(
  entry: WorkoutEntry,
  prior: WorkoutEntry,
  item?: PlanItem,
  priorItem?: PlanItem,
) {
  // Shared goals remain reserved even if an actual set was removed or skipped.
  // Other rows consume one slot of the matching type, including missed slots.
  const goals = new Set(
    item?.sets
      .filter((g) => priorItem?.sets.some((p) => p.id === g.id))
      .map((g) => g.id),
  );
  const remaining = prior.sets.filter((s) => !goals.has(s.id));
  return entry.sets.map((set) => {
    if (goals.has(set.id)) {
      const exact = prior.sets.find((s) => s.id === set.id);
      return exact?.done && sameType(set, exact) ? exact : undefined;
    }
    const index = remaining.findIndex((s) => sameType(set, s));
    if (index < 0) return undefined;
    const [match] = remaining.splice(index, 1);
    return match?.done ? match : undefined;
  });
}

type HintContext = Pick<WorkoutSession, "unit" | "plan"> & {
  entries: readonly WorkoutEntry[];
  exercise: Pick<Exercise, "load" | "version" | "equipment">;
};

function previousRows(
  earlier: readonly WorkoutSession[],
  entry: WorkoutEntry,
  { exercise, unit, entries, plan }: HintContext,
) {
  const sameExercise = (e: WorkoutEntry) => e.exerciseId === entry.exerciseId;
  const sameItem = (i: PlanItem) =>
    i.id === entry.id &&
    (i.exerciseId === entry.exerciseId || i.alternativeId === entry.exerciseId);
  const item = plan?.day.items.find(sameItem);
  const history = earlier.filter(
    (s) =>
      s.unit === unit &&
      s.status === "completed" &&
      s.data.entries.some((e) => e.sets.some((set) => set.done)),
  );
  // A more recent day B must not mask this position on day A.
  const linked =
    plan && item
      ? history.filter(
          (s) =>
            s.plan?.reference.programId === plan.reference.programId &&
            s.plan.day.id === plan.day.id &&
            s.plan.day.items.some((i) => i.id === item.id),
        )
      : [];
  if (
    !linked.length &&
    entries.some((e) => e.id !== entry.id && sameExercise(e))
  )
    return;
  const [source, next] = linked.length
    ? linked
    : history.filter(
        (s) =>
          (!item ||
            s.plan?.reference.programId !== plan?.reference.programId) &&
          s.data.entries.some(sameExercise),
      );
  if (
    !source ||
    (next && Date.parse(source.startedAt) === Date.parse(next.startedAt))
  )
    return;
  const [prior, duplicate] = source.data.entries.filter(
    (e) => sameExercise(e) && (!linked.length || e.id === entry.id),
  );
  if (!prior || duplicate) return;
  const priorItem = linked[0]?.plan?.day.items.find(sameItem);
  if (linked.length && !priorItem) return;
  const info = snapshot(source, prior);
  if (
    !info ||
    info.load !== exercise.load ||
    info.version !== exercise.version ||
    info.equipment.length !== exercise.equipment.length ||
    !info.equipment.every((key) => exercise.equipment.includes(key))
  )
    return;
  return {
    source,
    prior,
    item,
    priorItem,
    rows: pairRows(entry, prior, item, priorItem),
  };
}

type HintSession = Pick<WorkoutSession, "unit" | "plan" | "data" | "snapshots">;

export function previousMatch(
  earlier: readonly WorkoutSession[],
  current: HintSession,
  entry: WorkoutEntry,
) {
  const info = snapshot(current, entry);
  if (!info) return;
  const matched = previousRows(earlier, entry, {
    exercise: info,
    unit: current.unit,
    entries: current.data.entries,
    plan: current.plan,
  });
  if (matched) return { ...matched, exercise: info };
}

export function previous(
  earlier: readonly WorkoutSession[],
  current: HintSession,
  entry: WorkoutEntry,
) {
  return previousMatch(earlier, current, entry)?.rows ?? [];
}

export function additionalSet(
  earlier: readonly WorkoutSession[],
  current: WorkoutSession,
  entry: WorkoutEntry,
) {
  const last = entry.sets.at(-1);
  const draft =
    last?.kind === "work"
      ? asDraft(last)
      : { ...freshSet(), side: last?.side ?? "both" };
  const hint = previous(earlier, current, {
    ...entry,
    sets: [...entry.sets, draft],
  })[entry.sets.length];
  return hint ? asDraft(hint) : draft;
}

export function freshEntry(
  exercise: Exercise,
  earlier: readonly WorkoutSession[],
  unit: string,
  otherEntries: readonly WorkoutEntry[] = [],
): WorkoutEntry {
  const entry = {
    id: uuid(),
    exerciseId: exercise.id,
    group: 0,
    notes: "",
    sets: [freshSet()],
  };
  const hint = previousRows(earlier, entry, {
    exercise,
    unit,
    entries: otherEntries,
  })?.rows[0];
  if (hint) entry.sets[0] = asDraft(hint);
  return entry;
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
