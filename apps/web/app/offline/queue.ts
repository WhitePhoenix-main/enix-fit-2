import type {
  ExerciseSnapshot,
  Library,
  Profile,
  ProgramBook,
  TrainingLog,
  WorkoutCommand,
  WorkoutSession,
} from "@enix/api-client";
import { asOf, planSnapshot } from "../programs/schedule";
import {
  selectedTargets,
  draftValues,
  type SavedTargets,
} from "../engine/adjustments";
export type LocalData = {
  profile: Profile;
  library: Library;
  log: TrainingLog;
  queue: WorkoutCommand[];
  // Absent from Stage 06 entries until their first successful refresh.
  book?: ProgramBook;
  targets?: SavedTargets;
};
export type Collision = {
  operationId: string;
  local: WorkoutSession | null;
  remote: WorkoutSession | null;
  code: string;
};

export function snapshot(
  profile: Profile,
  library: Library,
  log: TrainingLog,
  book?: ProgramBook,
  targets?: SavedTargets,
): LocalData {
  if (
    profile.id !== library.userId ||
    log.userId !== profile.id ||
    (book && book.userId !== profile.id)
  )
    throw new Error("Account mismatch");
  return {
    profile: { ...profile, email: "" },
    library: { ...library, notes: [] },
    log,
    ...(book ? { book } : {}),
    ...(targets ? { targets } : {}),
    queue: [],
  };
}

export function applySession(
  log: TrainingLog,
  session: WorkoutSession,
  limit = 50,
): TrainingLog {
  const { status, id } = session;
  const closed = status === "completed" || status === "discarded";
  const history = log.history.filter((s) => s.id !== id);
  if (status === "completed") history.push(session);
  return {
    ...log,
    active: closed ? (log.active?.id === id ? null : log.active) : session,
    history: history
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, limit),
  };
}
export function lookup(log: TrainingLog, id: string) {
  return log.active?.id === id
    ? log.active
    : (log.history.find((s) => s.id === id) ?? null);
}
export class Changed extends Error {}
function project(
  { library, log, queue, book, targets }: LocalData,
  cmd: WorkoutCommand,
  time: string,
): WorkoutSession {
  const { sessionId: id, action, unit, timeZone, repeatedFrom, data } = cmd;
  const previous = lookup(log, id);
  let plan = previous?.plan;
  if (
    data.recovery != null &&
    (!["finish", "revise"].includes(action) ||
      !Number.isInteger(data.recovery) ||
      data.recovery < 1 ||
      data.recovery > 5)
  )
    throw new Changed();
  if (
    data.entries.some((entry) =>
      entry.sets.some((set) => set.skipped && (set.done || action === "start")),
    )
  )
    throw new Changed();
  if (cmd.adjustmentIds && (!cmd.plan || !cmd.adjustmentIds.length))
    throw new Changed();
  if (cmd.plan) {
    const ref = cmd.plan;
    const cached = book?.programs.find(
      (p) => p.id === ref.programId && p.version === ref.version,
    );
    const program = cached && asOf(cached, new Date(time));
    if (
      action !== "start" ||
      !program?.next ||
      program.next.id !== ref.slotId ||
      program.next.status !== "pending" ||
      log.history.some((h) => h.plan?.reference.slotId === ref.slotId)
    )
      throw new Changed();
    const target = planSnapshot(program, program.next);
    const applied = selectedTargets(program, targets, cmd.adjustmentIds);
    if (!applied) throw new Changed();
    if (applied.length) {
      const values = draftValues(target, applied);
      if (
        values.length !== data.entries.length ||
        values.some((sets, i) => {
          const entry = data.entries[i]!;
          return (
            entry.id !== target.day.items[i]!.id ||
            entry.exerciseId !== target.day.items[i]!.exerciseId ||
            sets.length !== entry.sets.length ||
            sets.some((goal, n) => {
              const draft = entry.sets[n]!;
              return (
                draft.id !== goal.id ||
                draft.done ||
                draft.weight !== goal.weight ||
                draft.reps !== goal.reps
              );
            })
          );
        })
      )
        throw new Changed();
    }
    const ids = new Set(
      target.day.items.flatMap((x) => [x.exerciseId, x.alternativeId]),
    );
    plan = {
      ...target,
      ...(applied.length ? { adjustments: applied } : {}),
      exercises: library.exercises
        .filter((x) => ids.has(x.id))
        .map((x) => ({ exerciseId: x.id, ru: x.ru.name, en: x.en.name })),
    };
  }
  if (
    action === "start"
      ? previous ||
        log.active ||
        cmd.baseRevision !== 0 ||
        queue.some((c) => c.sessionId === id)
      : !previous || previous.revision !== cmd.baseRevision
  )
    throw new Changed();
  if (previous) {
    const allowed =
      previous.status === "active"
        ? ["save", "pause", "finish", "discard"]
        : previous.status === "paused"
          ? ["resume", "finish", "discard"]
          : previous.status === "completed"
            ? ["revise"]
            : [];
    const last =
      queue.findLast((c) => c.sessionId === id)?.occurredAt ??
      previous.finishedAt ??
      previous.pausedAt ??
      previous.startedAt;
    if (!allowed.includes(action) || Date.parse(time) < Date.parse(last))
      throw new Changed();
  }
  const status =
    action === "pause"
      ? "paused"
      : action === "finish" || action === "revise"
        ? "completed"
        : action === "discard"
          ? "discarded"
          : "active";
  const snapshots = data.entries.map(
    ({ id: entryId, exerciseId }): ExerciseSnapshot => {
      const old = previous?.snapshots.find(
        (s) => s.entryId === entryId && s.exerciseId === exerciseId,
      );
      if (old) return old;
      const exercise = library.exercises.find((item) => item.id === exerciseId);
      if (!exercise) throw new Changed();
      const { version, ru, en, load, primary, secondary, equipment } = exercise;
      return {
        entryId,
        exerciseId,
        version,
        ru: ru.name,
        en: en.name,
        load,
        primary,
        secondary,
        equipment,
      };
    },
  );
  const pause = previous?.pausedAt
    ? Math.max(0, Date.parse(time) - Date.parse(previous.pausedAt))
    : 0;
  return {
    id,
    revision: cmd.baseRevision + 1,
    unit,
    timeZone,
    repeatedFrom,
    status,
    startedAt: previous?.startedAt ?? time,
    finishedAt:
      previous?.finishedAt ??
      (status === "completed" || status === "discarded" ? time : null),
    pausedMs: (previous?.pausedMs ?? 0) + pause,
    pausedAt: status === "paused" ? time : null,
    snapshots,
    data,
    ...(plan && status !== "discarded" ? { plan } : {}),
  };
}

export function enqueue(
  current: LocalData,
  cmd: WorkoutCommand,
  now = new Date().toISOString(),
) {
  const session = project(current, cmd, now);
  const request = { ...cmd, occurredAt: now };
  return {
    session,
    next: {
      ...current,
      log: applySession(current.log, session, Infinity),
      queue: [...current.queue, request],
    },
  };
}

type Receipt = {
  session: WorkoutSession;
  revision: number;
  operationId: string | null;
};
export function acknowledge(
  current: LocalData,
  result: Receipt,
): LocalData | null {
  const [first, ...queue] = current.queue;
  if (
    !first ||
    result.operationId !== first.operationId ||
    result.session.id !== first.sessionId ||
    result.revision !== first.baseRevision + 1 ||
    !Number.isSafeInteger(result.session.revision) ||
    result.session.revision < result.revision
  )
    throw new Error("Invalid operation receipt");
  const dependent = queue.find((c) => c.sessionId === first.sessionId);
  // The body of a replay can describe an edit from another device.
  if (
    dependent &&
    (dependent.baseRevision !== result.revision ||
      result.session.revision !== result.revision)
  )
    return null;
  return {
    ...current,
    queue,
    log: dependent
      ? current.log
      : applySession(current.log, result.session, Infinity),
  };
}
export function canReplace({ local, remote, code }: Collision) {
  return !!(
    local &&
    remote &&
    remote.id === local.id &&
    remote.status === local.status &&
    (remote.status === "active" || remote.status === "completed") &&
    ["replayed", "stale_revision"].includes(code)
  );
}
export function canKeepFree(current: LocalData, issue: Collision) {
  const first = current.queue[0];
  const { local, remote, code, operationId } = issue;
  const reference = local?.plan?.reference;
  return !!(
    (code === "plan_changed" ||
      code === "slot_changed" ||
      (code === "adjustment_changed" && !!first?.adjustmentIds?.length)) &&
    remote === null &&
    first?.action === "start" &&
    first.operationId === operationId &&
    first.baseRevision === 0 &&
    first.plan &&
    local &&
    local.status !== "discarded" &&
    lookup(current.log, first.sessionId) === local &&
    reference &&
    reference.programId === first.plan.programId &&
    reference.version === first.plan.version &&
    reference.slotId === first.plan.slotId
  );
}

export function keepFree(current: LocalData, issue: Collision): LocalData {
  const [first, ...tail] = current.queue;
  if (!first || !issue.local || !canKeepFree(current, issue))
    throw new Changed();
  // Only the rejected start carries a plan reference. Later commands target
  // the same session and must keep their original IDs, timestamps and order.
  const start = { ...first, operationId: crypto.randomUUID() };
  const session = { ...issue.local };
  delete start.plan;
  delete start.adjustmentIds;
  delete session.plan;
  const { log } = current;
  return {
    ...current,
    queue: [start, ...tail],
    log: {
      ...log,
      active: log.active === issue.local ? session : log.active,
      history: log.history.map((row) => (row === issue.local ? session : row)),
    },
  };
}

export function resolve(
  current: LocalData,
  issue: Collision,
  keepLocal: boolean,
): LocalData {
  const { local, remote, operationId } = issue;
  const first = current.queue[0];
  if (
    !first ||
    first.operationId !== operationId ||
    lookup(current.log, first.sessionId) !== local
  )
    throw new Changed();
  const queue = current.queue.filter((c) => c.sessionId !== first.sessionId);
  let log = {
    ...current.log,
    active:
      current.log.active?.id === first.sessionId ? null : current.log.active,
    history: current.log.history.filter((s) => s.id !== first.sessionId),
  };
  if (
    remote &&
    (remote.status === "completed" ||
      remote.status === "discarded" ||
      !log.active ||
      log.active.id === remote.id)
  )
    log = applySession(log, remote, Infinity);
  if (!keepLocal) return { ...current, log, queue };
  if (!canReplace(issue) || !remote || !local) throw new Changed();
  const merged = enqueue(
    { ...current, log, queue: [] },
    {
      ...first,
      action: remote.status === "completed" ? "revise" : "save",
      baseRevision: remote.revision,
      operationId: crypto.randomUUID(),
      plan: null,
      adjustmentIds: null,
      data: local.data,
    },
  );
  return { ...merged.next, queue: [...merged.next.queue, ...queue] };
}
