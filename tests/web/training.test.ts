import { describe, it, expect } from "vitest";
import type { WorkoutSession, WorkoutEntry, Profile } from "@enix/api-client";
import {
  asClock,
  command,
  elapsed,
  freshSet,
  moveEntry,
  previous,
  rest,
  restTime,
  startData,
  stats,
  switchClock,
} from "../../apps/web/app/training/model";

const zero = Date.parse("2026-01-03T11:00:00Z");
const instant = (ms: number) => new Date(zero + ms).toISOString();
const entry: WorkoutEntry = {
  id: crypto.randomUUID(),
  notes: "A",
  exerciseId: crypto.randomUUID(),
  group: 2,
  sets: [
    { ...freshSet(), reps: 9, weight: 55, done: true, rir: 0, notes: "B" },
    freshSet(),
  ],
};
const session: WorkoutSession = {
  id: crypto.randomUUID(),
  unit: "kg",
  timeZone: "Asia/Irkutsk",
  repeatedFrom: null,
  revision: 7,
  startedAt: instant(0),
  finishedAt: null,
  pausedMs: 3000,
  pausedAt: null,
  status: "active",
  snapshots: [],
  data: { ...startData("A"), entries: [entry], restUntil: instant(120000) },
};
const profile: Profile = {
  id: crypto.randomUUID(),
  email: "test@example.invalid",
  displayName: "Example",
  onboarded: true,
  unit: "lb",
  locale: "en",
  theme: "light",
  timeZone: "UTC",
};

describe("workout clock", () => {
  it("excludes previous and open pauses, handles tab suspension", () => {
    expect(asClock(elapsed(session, zero + 3606000))).toBe("1:00:03");
    expect(
      asClock(
        elapsed({ ...session, pausedAt: instant(27000) }, zero + 3600000),
      ),
    ).toBe("00:24");
    expect(elapsed(session, zero - 1)).toBe(0);
    expect(restTime(session.data, zero + 125000)).toBe(0);
  });
  it("freezes then resumes a deadline using the remaining interval", () => {
    const data = switchClock(session, zero + 27000);
    expect(data.restLeftMs).toBe(93000);
    expect(data.restUntil).toBeNull();
    const resumed = switchClock(
      { ...session, status: "paused", data },
      zero + 101000,
    );
    expect(resumed.restUntil).toBe(instant(194000));
    expect(rest(resumed, 0).restUntil).toBeNull();
    expect(asClock(1, true)).toBe("00:01");
  });
});
describe("training log", () => {
  it("preserves order on moves and never edits the original array", () => {
    const entries = [entry, { ...entry, id: "2" }];
    expect(moveEntry(entries, "2", -1).map((e) => e.id)).toEqual([
      "2",
      entry.id,
    ]);
    expect(moveEntry(entries, entry.id, -1)).toBe(entries);
    expect(entries[0]).toBe(entry);
  });
  it("never promotes previous results to fact, nor treats kg as lb", () => {
    expect(stats(session.data)).toEqual({ done: 1, count: 2, left: 1 });
    expect(previous([session], entry.exerciseId, "kg")).toHaveLength(1);
    expect(previous([session], entry.exerciseId, "lb")).toHaveLength(0);
    const draft = startData("Repeat", session);
    expect(stats(draft)).toEqual({ done: 0, count: 2, left: 2 });
    const first = draft.entries[0]!;
    expect(first.id).not.toBe(entry.id);
    expect(first.sets[0]!.id).not.toBe(entry.sets[0]!.id);
    expect(first.sets[0]).toMatchObject({
      weight: 55,
      reps: 9,
      rir: null,
      notes: "",
      done: false,
    });
    const repeat = command(profile, "start", draft, undefined, session);
    expect(repeat).toMatchObject({
      baseRevision: 0,
      unit: "kg",
      timeZone: "UTC",
      repeatedFrom: session.id,
    });
    expect(repeat.sessionId).not.toBe(session.id);
    expect(command(profile, "save", session.data, session)).toMatchObject({
      baseRevision: 7,
      unit: "kg",
      timeZone: "Asia/Irkutsk",
    });
  });
});
