import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkoutSession, WorkoutEntry, Profile } from "@enix/api-client";
import { example } from "../fixtures/engine";
import { Active } from "../../apps/web/app/training/Active";
import {
  additionalSet,
  asClock,
  command,
  earlierWorkouts,
  elapsed,
  freshEntry,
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
const exercise = {
  ...example().library.exercises.find((e) => e.media === "bench")!,
  id: entry.exerciseId,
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
  snapshots: [
    {
      entryId: entry.id,
      exerciseId: exercise.id,
      version: exercise.version,
      ru: exercise.ru.name,
      en: exercise.en.name,
      load: exercise.load,
      primary: exercise.primary,
      secondary: exercise.secondary,
      equipment: exercise.equipment,
    },
  ],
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

it("T02/T06 uses only earlier completed lifts for both the previous column and exercise drafts", () => {
  const row = (offset: number, weight: number): WorkoutSession => ({
    ...session,
    status: "completed",
    id: crypto.randomUUID(),
    startedAt: instant(offset),
    finishedAt: instant(offset + 1000),
    data: {
      ...startData("Test"),
      entries: [
        {
          ...entry,
          sets: [{ ...freshSet(), done: true, weight, reps: 8 }],
        },
      ],
    },
  });
  const before = row(-60000, 40);
  const middle = row(0, 50);
  const after = row(60000, 60);
  const unfinished = row(-20000, 46);
  unfinished.data.entries[0]!.sets[0]!.done = false;
  const records: WorkoutSession[] = [
    after,
    row(-70000, 35),
    middle,
    { ...row(-50000, 41), unit: "lb" },
    { ...row(-40000, 42), status: "discarded" },
    { ...row(-30000, 43), id: middle.id },
    unfinished,
    { ...row(-10000, 44), finishedAt: instant(10000) },
    {
      ...row(0, 45),
      startedAt: "2026-01-03T19:00:00+08:00",
      finishedAt: instant(0),
    },
    before,
  ];
  const prior = earlierWorkouts(Object.freeze(records), middle);
  expect(previous(prior, middle, middle.data.entries[0]!)).toEqual(
    before.data.entries[0]!.sets,
  );
  expect(freshEntry(exercise, prior, middle.unit).sets[0]).toMatchObject({
    done: false,
    weight: 40,
    reps: 8,
  });
  expect(earlierWorkouts([before, middle, after], before)).toEqual([]);
  expect(earlierWorkouts([before, middle, after], after)).toEqual([
    middle,
    before,
  ]);
  const html = renderToStaticMarkup(
    createElement(Active, {
      profile,
      session: middle,
      history: records,
      busy: false,
      hasSyncStatus: false,
      blocked: false,
      send: async () => undefined,
      onClose: () => {},
    }),
  );
  expect(html).toContain("40 kg × 8");
  expect(html).toContain("50 kg × 8");
  expect(html).not.toContain("60 kg");
});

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
  it("keeps a skip in its slot, only counting facts and discarding skip flags on a new set or repeat", () => {
    const skipped = { ...freshSet(), skipped: true, weight: 52.5, reps: 6 };
    const source = { ...entry, sets: [entry.sets[0]!, skipped] };
    const current = {
      ...session,
      data: { ...session.data, entries: [source] },
    };
    expect(stats(current.data)).toEqual({ done: 1, count: 2, left: 1 });
    const newRow = additionalSet([], current, source);
    expect(newRow.skipped).toBeFalsy();
    expect(newRow).toMatchObject({ done: false, weight: 52.5, reps: 6 });
    const copied = startData("Again", current).entries[0]!.sets[1]!;
    expect(copied.skipped).toBeFalsy();
    expect(copied.done).toBe(false);
    expect(skipped.skipped).toBe(true);
  });

  it("distinguishes all four row states and only shows skipped rows for unfinished sets in history", () => {
    const sets = [
      entry.sets[0]!,
      { ...freshSet(), skipped: true },
      freshSet(),
      freshSet(),
    ];
    function states(status: WorkoutSession["status"]) {
      const current = {
        ...session,
        status,
        data: { ...session.data, entries: [{ ...entry, sets }] },
      };
      const html = renderToStaticMarkup(
        createElement(Active, {
          profile,
          session: current,
          history: [],
          busy: false,
          hasSyncStatus: false,
          blocked: false,
          send: async () => undefined,
          onClose: () => {},
        }),
      );
      return [
        ...html.matchAll(/class="working-set"[^>]+data-state="(\w+)"/g),
      ].map((match) => match[1]);
    }
    expect(states("active")).toEqual(["done", "skipped", "current", "future"]);
    expect(states("completed")).toEqual([
      "done",
      "skipped",
      "skipped",
      "skipped",
    ]);
  });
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
    const source: WorkoutSession = {
      ...session,
      id: crypto.randomUUID(),
      status: "completed",
      startedAt: instant(-60000),
      finishedAt: instant(-30000),
    };
    expect(previous([source], session, entry)).toEqual([
      entry.sets[0],
      undefined,
    ]);
    expect(previous([source], { ...session, unit: "lb" }, entry)).toEqual([]);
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
