import { describe, expect, it } from "vitest";
import type {
  Exercise,
  Library,
  PlanSlot,
  Profile,
  ProgramView,
  TrainingLog,
  WorkoutSession,
} from "@enix/api-client";
import {
  acknowledge,
  applySession,
  canKeepFree,
  canReplace,
  Changed,
  enqueue,
  keepFree,
  lookup,
  resolve,
  snapshot,
  type Collision,
  type LocalData,
} from "../../apps/web/app/offline/queue";
import { plannedStart, template } from "../../apps/web/app/programs/model";
import {
  command,
  elapsed,
  freshEntry,
  rest,
  startData,
  switchClock,
  type Action,
} from "../../apps/web/app/training/model";

const profile: Profile = {
  id: crypto.randomUUID(),
  email: "athlete@example.invalid",
  displayName: "Example",
  onboarded: true,
  locale: "ru",
  theme: "dark",
  unit: "kg",
  timeZone: "Asia/Irkutsk",
};
const exercise: Exercise = {
  id: crypto.randomUUID(),
  version: 3,
  ru: { name: "Приседание", steps: [], mistakes: [] },
  en: { name: "Squat", steps: [], mistakes: [] },
  primary: ["quads"],
  secondary: ["glutes"],
  equipment: ["none"],
  movement: "squat",
  load: "bodyweight",
  alternatives: [],
  source: "",
  media: "",
  custom: false,
};
const library: Library = {
  userId: profile.id,
  exercises: [exercise],
  notes: [{ exerciseId: exercise.id, text: "private" }],
  gyms: [],
};
const log: TrainingLog = { userId: profile.id, active: null, history: [] };
const empty = () => snapshot(profile, library, log);
const clock = (seconds: number) =>
  Date.parse("2025-01-01T10:00:00Z") + seconds * 1000;
const at = (seconds: number) => new Date(clock(seconds)).toISOString();

function begin(current = empty(), seconds = 0) {
  const data = startData("Session");
  data.entries.push(freshEntry(exercise, [], profile.unit));
  return enqueue(current, command(profile, "start", data), at(seconds));
}
type Step = { session: WorkoutSession; next: LocalData };
function advance(
  { session, next }: Step,
  action: Action,
  seconds: number,
  data = session.data,
) {
  return enqueue(next, command(profile, action, data, session), at(seconds));
}
function record(opened: Step) {
  const data = structuredClone(opened.session.data);
  const set = data.entries[0]!.sets[0]!;
  set.done = true;
  set.reps = 10;
  return advance(opened, "save", 10, rest(data, 60_000, clock(10)));
}
function receipt({ next, session }: Step) {
  return {
    session,
    operationId: next.queue.at(-1)!.operationId,
    revision: session.revision,
  };
}
function conflict({ next, session }: Step, code = "stale_revision"): Collision {
  return {
    code,
    operationId: next.queue[0]!.operationId,
    local: session,
    remote: {
      ...session,
      revision: session.revision + 2,
      data: { ...session.data, notes: "server" },
    },
  };
}

describe("offline workout projection", () => {
  it("keeps a skipped draft across offline pause, rejects a contradictory fact", () => {
    const current = begin();
    const data = structuredClone(current.session.data);
    const set = data.entries[0]!.sets[0]!;
    set.skipped = true;
    set.reps = 8;
    expect(() =>
      enqueue(empty(), command(profile, "start", data), at(0)),
    ).toThrow(Changed);
    const saved = advance(current, "save", 3, data);
    const paused = advance(saved, "pause", 8);
    const resumed = advance(paused, "resume", 18);
    expect(resumed.session.data.entries[0]!.sets[0]).toMatchObject({
      skipped: true,
      done: false,
      reps: 8,
    });
    const invalid = structuredClone(data);
    invalid.entries[0]!.sets[0]!.done = true;
    expect(() => advance(resumed, "save", 19, invalid)).toThrow(Changed);
    expect(resumed.next.queue.at(-1)?.data).toEqual(data);
  });
  it("only accepts optional integral recovery on finish and revision", () => {
    const s = record(begin());
    for (const recovery of [0, 6, 2.5, NaN])
      expect(() =>
        advance(s, "finish", 11, { ...s.session.data, recovery }),
      ).toThrow(Changed);
    expect(() =>
      advance(s, "save", 11, { ...s.session.data, recovery: 3 }),
    ).toThrow(Changed);
    const done = advance(s, "finish", 11, { ...s.session.data, recovery: 1 });
    expect(done.session.data.recovery).toBe(1);
    const changed = advance(done, "revise", 12, {
      ...done.session.data,
      recovery: 5,
    });
    expect(changed.session.data.recovery).toBe(5);
    expect(
      advance(changed, "revise", 13, {
        ...changed.session.data,
        recovery: null,
      }).session.data.recovery,
    ).toBeNull();
  });
  it("isolates accounts and strips email and library notes without editing the sources", () => {
    const data = empty();
    expect(data.profile.email).toBe("");
    expect(data.library.notes).toEqual([]);
    expect(profile.email).toBe("athlete@example.invalid");
    expect(library.notes).toHaveLength(1);
    const userId = crypto.randomUUID();
    expect(() => snapshot(profile, { ...library, userId }, log)).toThrow();
    expect(() => snapshot(profile, library, { ...log, userId })).toThrow();
  });

  it("tracks event times, freezes rest, and counts a final open pause exactly once", () => {
    const opened = begin();
    const saved = record(opened);
    const paused = advance(
      saved,
      "pause",
      25,
      switchClock(saved.session, clock(25)),
    );
    expect(paused.session).toMatchObject({
      status: "paused",
      pausedAt: at(25),
      data: { restUntil: null, restLeftMs: 45_000 },
    });
    const resumed = advance(
      paused,
      "resume",
      85,
      switchClock(paused.session, clock(85)),
    );
    expect(resumed.session).toMatchObject({
      status: "active",
      pausedMs: 60_000,
      pausedAt: null,
      data: { restUntil: at(130), restLeftMs: 0 },
    });
    const second = advance(
      resumed,
      "pause",
      140,
      switchClock(resumed.session, clock(140)),
    );
    const closed = advance(second, "finish", 155);
    expect(closed.session).toMatchObject({
      startedAt: at(0),
      finishedAt: at(155),
      pausedMs: 75_000,
      pausedAt: null,
      revision: 6,
      status: "completed",
    });
    expect(elapsed(closed.session, clock(1000))).toBe(80_000);
    expect(closed.next.log.active).toBeNull();
    expect(closed.next.log.history).toEqual([closed.session]);
    expect(closed.next.queue.map((cmd) => cmd.occurredAt)).toEqual(
      [0, 10, 25, 85, 140, 155].map(at),
    );
    expect(closed.next.queue.map((cmd) => cmd.baseRevision)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(opened.next.queue).toHaveLength(1);
    expect(opened.next.queue[0]!.data.entries[0]!.sets[0]!.done).toBe(false);
    const revised = advance(closed, "revise", 300, {
      ...closed.session.data,
      notes: "edit",
    });
    expect(revised.session.finishedAt).toBe(at(155));
    expect(revised.next.log.history).toEqual([revised.session]);
  });

  it("keeps historical exercise labels and rejects missing exercises and stale edits", () => {
    const opened = begin();
    expect(opened.session.snapshots[0]).toMatchObject({
      exerciseId: exercise.id,
      version: 3,
      ru: "Приседание",
      en: "Squat",
    });
    const next = { ...opened.next, library: { ...library, exercises: [] } };
    const saved = record({ ...opened, next });
    expect(saved.session.snapshots).toEqual(opened.session.snapshots);
    const changed = structuredClone(saved.session.data);
    changed.entries[0]!.exerciseId = crypto.randomUUID();
    expect(() => advance(saved, "save", 20, changed)).toThrow(Changed);
    expect(() => begin(saved.next)).toThrow(Changed);
    expect(() => advance({ ...opened, next: saved.next }, "pause", 30)).toThrow(
      Changed,
    );
    expect(() => advance({ ...opened, next: empty() }, "save", 40)).toThrow(
      Changed,
    );
  });

  it("rejects illegal transitions without advancing the head of the queue", () => {
    const saved = record(begin());
    const paused = advance(
      saved,
      "pause",
      20,
      switchClock(saved.session, clock(20)),
    );
    const closed = advance(paused, "finish", 90, rest(paused.session.data, 0));
    for (const action of ["resume", "revise"] as const) {
      expect(() => advance(saved, action, 100)).toThrow(Changed);
    }
    for (const action of ["save", "pause", "revise"] as const) {
      expect(() => advance(paused, action, 100)).toThrow(Changed);
    }
    for (const action of [
      "save",
      "pause",
      "resume",
      "finish",
      "discard",
    ] as const) {
      expect(() => advance(closed, action, 100)).toThrow(Changed);
    }
    expect(closed.next.queue.map((cmd) => cmd.action)).toEqual([
      "start",
      "save",
      "pause",
      "finish",
    ]);
  });

  it("rejects clock rollback within one workout but accepts a tied millisecond", () => {
    const saved = record(begin());
    expect(() => advance(saved, "pause", 9)).toThrow(Changed);
    const paused = advance(saved, "pause", 10);
    expect(paused.session.pausedAt).toBe(at(10));
    const confirmed = { ...paused, next: { ...paused.next, queue: [] } };
    expect(() => advance(confirmed, "resume", 9)).toThrow(Changed);
    const finished = advance(
      confirmed,
      "finish",
      20,
      rest(paused.session.data, 0),
    );
    const revised = advance(finished, "revise", 50);
    const other = begin(revised.next, 100);
    const interleaved = { ...revised, next: other.next };
    expect(() => advance(interleaved, "revise", 49)).toThrow(Changed);
    expect(advance(interleaved, "revise", 51).next.log.active).toEqual(
      other.session,
    );
  });

  it("does not evict unsent sessions beyond the normal history limit", () => {
    const saved = record(begin());
    const closed = advance(saved, "finish", 90, rest(saved.session.data, 0));
    const history = Array.from({ length: 50 }, (_, i) => ({
      ...closed.session,
      id: crypto.randomUUID(),
      startedAt: at(-200 * (i + 1)),
      finishedAt: at(-200 * (i + 1) + 90),
    }));
    const original = { ...log, history };
    expect(applySession(original, closed.session).history).toHaveLength(50);
    const pending = advance(
      {
        ...saved,
        next: { ...saved.next, log: { ...original, active: saved.session } },
      },
      "finish",
      90,
      closed.session.data,
    );
    expect(pending.next.log.history).toHaveLength(51);
    expect(pending.next.log.history[0]).toEqual(closed.session);
    expect(lookup(pending.next.log, history[49]!.id)).toEqual(history[49]);
  });
});

describe("offline receipts", () => {
  it("acknowledges only the head while preserving newer local edits and exact retry payloads", () => {
    const opened = begin();
    const saved = record(opened);
    const closed = advance(saved, "finish", 20, rest(saved.session.data, 0));
    const afterStart = acknowledge(closed.next, receipt(opened))!;
    expect(afterStart.log).toEqual(closed.next.log);
    expect(afterStart.queue).toEqual(closed.next.queue.slice(1));
    expect(() => acknowledge(afterStart, receipt(opened))).toThrow();
    const afterSave = acknowledge(afterStart, receipt(saved))!;
    expect(lookup(afterSave.log, saved.session.id)).toEqual(closed.session);
    const latest = {
      ...closed.session,
      revision: 8,
      data: { ...closed.session.data, notes: "other device" },
    };
    const synced = acknowledge(afterSave, {
      ...receipt(closed),
      session: latest,
    })!;
    expect(synced.queue).toEqual([]);
    expect(synced.log.history).toEqual([latest]);
    expect(() => acknowledge(synced, receipt(closed))).toThrow();
  });

  it("rejects absent, mismatched and malformed operation receipts", () => {
    const opened = begin();
    const ack = receipt(opened);
    const invalid = [
      { ...ack, operationId: null },
      { ...ack, operationId: crypto.randomUUID() },
      { ...ack, session: { ...ack.session, id: crypto.randomUUID() } },
      ...[0, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1].map((revision) => ({
        ...ack,
        session: { ...ack.session, revision },
      })),
      ...[0, 0.5, 2, Number.NaN].map((revision) => ({ ...ack, revision })),
    ];
    for (const result of invalid) {
      expect(() => acknowledge(opened.next, result)).toThrow();
    }
    expect(opened.next.queue).toHaveLength(1);
  });

  it("blocks dependent writes when replay returns a newer revision or the chain has a gap", () => {
    const opened = begin();
    const saved = record(opened);
    const ahead = {
      ...receipt(opened),
      session: { ...opened.session, revision: 4 },
    };
    expect(acknowledge(saved.next, ahead)).toBeNull();
    const broken = structuredClone(saved.next);
    broken.queue[1]!.baseRevision = 3;
    expect(acknowledge(broken, receipt(opened))).toBeNull();
    expect(saved.next.queue).toHaveLength(2);
    expect(saved.next.log.active).toEqual(saved.session);
  });
});

describe("offline conflict resolution", () => {
  function planned() {
    const catalog = {
      ...library,
      exercises: [{ ...exercise, media: "squat" }],
    };
    const plan = template(profile, catalog, "body");
    const block = plan.blocks[0]!;
    const next: PlanSlot = {
      id: crypto.randomUUID(),
      ordinal: 1,
      blockId: block.id,
      dayId: block.days[0]!.id,
      week: 1,
      originalDate: plan.startOn,
      date: plan.startOn,
      status: "pending",
      sessionId: null,
    };
    const program: ProgramView = {
      id: crypto.randomUUID(),
      revision: 1,
      version: 1,
      plan,
      next,
      slots: [next],
    };
    const data = snapshot(profile, catalog, log, {
      userId: profile.id,
      programs: [program],
    });
    return enqueue(data, plannedStart(profile, program), at(0));
  }

  it.each(["plan_changed", "slot_changed"])(
    "keeps all facts and subsequent operations after an unaccepted planned start (%s)",
    (code) => {
      const saved = record(planned());
      const paused = advance(
        saved,
        "pause",
        25,
        switchClock(saved.session, clock(25)),
      );
      const finished = advance(paused, "finish", 90, {
        ...rest(paused.session.data, 0),
        notes: "Complete",
      });
      const other = begin(finished.next, 120);
      for (const step of [
        saved,
        paused,
        finished,
        { ...finished, next: other.next },
      ]) {
        const issue = { ...conflict(step, code), remote: null };
        expect(canKeepFree(step.next, issue)).toBe(true);
        expect(canReplace(issue)).toBe(false);
        const result = keepFree(step.next, issue);
        const [start, ...tail] = result.queue;
        const original = step.next.queue[0]!;
        expect(start!.operationId).not.toEqual(original.operationId);
        expect(start).not.toHaveProperty("plan");
        expect({
          ...start,
          plan: original.plan,
          operationId: original.operationId,
        }).toEqual(original);
        expect(tail).toEqual(step.next.queue.slice(1));
        expect(result.book).toEqual(step.next.book);
        const free = lookup(result.log, step.session.id);
        expect(free).not.toHaveProperty("plan");
        expect({ ...free, plan: step.session.plan }).toEqual(step.session);
        expect(original.plan).toBeDefined();
        expect(step.session.plan).toBeDefined();
        if (step.next === other.next)
          expect(result.log.active).toBe(other.session);
        expect(() => keepFree(result, issue)).toThrow(Changed);
      }
    },
  );

  it("only detaches a matching planned start that the server rejected and does not have", () => {
    const opened = planned();
    const { next, session } = opened;
    const issue = { ...conflict(opened, "plan_changed"), remote: null };
    for (const wrong of [
      { ...issue, operationId: crypto.randomUUID() },
      { ...issue, local: null },
      { ...issue, remote: session },
      { ...issue, code: "already_active" },
      { ...issue, code: "operation_reused" },
      { ...issue, code: "stale_revision" },
    ]) {
      expect(canKeepFree(next, wrong)).toBe(false);
      expect(() => keepFree(next, wrong)).toThrow(Changed);
    }
    const first = next.queue[0]!;
    for (const changed of [
      { ...first, action: "save" },
      { ...first, baseRevision: 1 },
      { ...first, plan: null },
      { ...first, plan: { ...first.plan!, slotId: crypto.randomUUID() } },
    ]) {
      expect(() => keepFree({ ...next, queue: [changed] }, issue)).toThrow(
        Changed,
      );
    }
    const free = begin();
    expect(
      canKeepFree(free.next, {
        ...conflict(free, "slot_changed"),
        remote: null,
      }),
    ).toBe(false);
    const discarded = advance(opened, "discard", 3);
    expect(() => keepFree(discarded.next, issue)).toThrow(Changed);
  });

  it("rebases an explicit local choice on the latest active revision with a fresh operation", () => {
    const saved = record(begin());
    const issue = conflict(saved, "replayed");
    expect(canReplace(issue)).toBe(true);
    const merged = resolve(saved.next, issue, true);
    expect(merged.queue).toHaveLength(1);
    expect(merged.queue[0]).toMatchObject({
      sessionId: saved.session.id,
      baseRevision: issue.remote!.revision,
      action: "save",
      data: saved.session.data,
    });
    expect(saved.next.queue.map((item) => item.operationId)).not.toContain(
      merged.queue[0]!.operationId,
    );
    expect(merged.log.active?.revision).toBe(issue.remote!.revision + 1);
  });

  it.each([true, false])(
    "preserves unrelated work when resolving a completed workout, keepLocal=%s",
    (keepLocal) => {
      const saved = record(begin());
      const closed = advance(saved, "finish", 90, rest(saved.session.data, 0));
      const edited = advance(
        { ...closed, next: { ...closed.next, queue: [] } },
        "revise",
        100,
        {
          ...closed.session.data,
          notes: "local",
        },
      );
      const issue = conflict(edited);
      const other = begin(edited.next, 120);
      const resolved = resolve(other.next, issue, keepLocal);
      expect(resolved.log.active).toEqual(other.session);
      expect(resolved.queue.at(-1)).toEqual(other.next.queue.at(-1));
      expect(resolved.log.history).toHaveLength(1);
      if (keepLocal) {
        expect(resolved.queue).toHaveLength(2);
        expect(resolved.queue[0]).toMatchObject({
          action: "revise",
          baseRevision: issue.remote!.revision,
          data: edited.session.data,
        });
        expect(resolved.log.history[0]!.finishedAt).toBe(
          closed.session.finishedAt,
        );
      } else {
        expect(resolved.queue).toHaveLength(1);
        expect(resolved.log.history[0]).toEqual(issue.remote);
      }
    },
  );

  it("never revives a cancelled workout on a replay or a conflict", () => {
    const opened = begin();
    const saved = record(opened);
    const marker: WorkoutSession = {
      ...opened.session,
      status: "discarded",
      revision: 2,
      finishedAt: at(20),
      snapshots: [],
      data: startData(""),
    };
    const replay = { ...receipt(opened), session: marker };
    expect(acknowledge(saved.next, replay)).toBeNull();
    expect(acknowledge(opened.next, replay)!.log).toEqual(log);
    const issue = { ...conflict(saved, "replayed"), remote: marker };
    expect(canReplace(issue)).toBe(false);
    expect(() => resolve(saved.next, issue, true)).toThrow(Changed);
    const accepted = resolve(saved.next, issue, false);
    expect(accepted.log).toEqual(log);
    expect(accepted.queue).toEqual([]);
    const cancelled = advance(saved, "discard", 30);
    expect(lookup(cancelled.next.log, opened.session.id)).toBeNull();
    expect(() =>
      advance({ ...saved, next: cancelled.next }, "save", 40),
    ).toThrow(Changed);
    const retryStart = {
      ...command(profile, "start", opened.session.data),
      sessionId: opened.session.id,
    };
    expect(() => enqueue(cancelled.next, retryStart, at(40))).toThrow(Changed);
  });

  it("keeps an unrelated local workout visible when the server still has the previous one open", () => {
    const saved = record(begin());
    const closed = advance(saved, "finish", 90, rest(saved.session.data, 0));
    const current = begin(closed.next, 120);
    const issue = { ...conflict(closed), remote: saved.session };
    expect(canReplace(issue)).toBe(false);
    const resolved = resolve(current.next, issue, false);
    expect(resolved.log.active).toEqual(current.session);
    expect(resolved.log.history).toEqual([]);
    expect(resolved.queue).toEqual([current.next.queue.at(-1)]);
  });

  it("rejects stale decisions, missing targets and incompatible replacement states", () => {
    const opened = begin();
    const saved = record(opened);
    const issue = conflict(opened);
    expect(() => resolve(saved.next, issue, false)).toThrow(Changed);
    expect(() =>
      resolve(
        opened.next,
        { ...issue, operationId: crypto.randomUUID() },
        true,
      ),
    ).toThrow(Changed);
    for (const blocked of [
      { ...issue, code: "already_active" },
      { ...issue, code: "immutable_metadata" },
      { ...issue, remote: null },
      { ...issue, remote: begin().session },
      { ...issue, remote: advance(opened, "pause", 5).session },
    ]) {
      expect(canReplace(blocked)).toBe(false);
      expect(() => resolve(opened.next, blocked, true)).toThrow(Changed);
    }
  });
});
