import { expect, test } from "vitest";
import type { WorkoutSession, WorkoutSet } from "@enix/api-client";
import { freshSet } from "../../apps/web/app/training/model";
import {
  historyRows,
  localStart,
  monthGrid,
  setLabels,
  setResult,
  shiftMonth,
} from "../../apps/web/app/training/historyModel";

function session(...sets: WorkoutSet[]): WorkoutSession {
  return {
    id: "session",
    revision: 3,
    status: "completed",
    timeZone: "Asia/Irkutsk",
    unit: "lb",
    startedAt: "2026-12-31T15:55:00Z",
    finishedAt: "2026-12-31T16:05:11Z",
    pausedAt: null,
    pausedMs: 12000,
    repeatedFrom: null,
    snapshots: [],
    data: {
      title: "Test",
      notes: "",
      restUntil: null,
      restLeftMs: 0,
      entries: [
        { id: "entry", exerciseId: "exercise", notes: "", group: 0, sets },
      ],
    },
  };
}

test("calendar dates use each start zone, including sessions ending after midnight", () => {
  const first = session();
  const second = { ...first, id: "second", startedAt: "2026-12-31T16:01:00Z" };
  const third = { ...second, id: "third", timeZone: "America/New_York" };
  const starts = historyRows([first, second, third]);
  expect(starts[0]).toMatchObject({ date: "2027-01-01", time: "00:01" });
  expect(starts[1]).toMatchObject({ date: "2026-12-31", time: "11:01" });
  expect(starts[2]).toMatchObject({
    date: "2026-12-31",
    time: "23:55",
    duration: "09:59",
  });
});

test("daylight saving time changes wall time but does not add a training hour", () => {
  const s = {
    ...session(),
    timeZone: "America/New_York",
    startedAt: "2026-03-08T06:55:00Z",
    finishedAt: "2026-03-08T07:05:00Z",
    pausedMs: 0,
  };
  expect(historyRows([s])[0]).toMatchObject({
    date: "2026-03-08",
    time: "01:55",
    duration: "10:00",
  });
  expect(localStart(new Date(s.finishedAt), s.timeZone).time).toBe("03:05");
});

test("imported workouts show only the time information supplied by the source", () => {
  const record = session();
  for (const importSource of ["liftosaur", "fitnotes"] as const) {
    const [row] = historyRows([
      { ...record, importSource, finishedAt: record.startedAt },
    ]);
    expect(row).toMatchObject({
      date: "2026-12-31",
      time: importSource === "fitnotes" ? null : "23:55",
      duration: null,
    });
  }
  expect(historyRows([{ ...record, importSource: "enix" }])[0]!.duration).toBe(
    "09:59",
  );
});

test("an unsupported zone is explicitly identified as UTC", () => {
  expect(
    localStart(new Date("2026-01-01T00:00:00Z"), "Future/New_City"),
  ).toEqual({
    date: "2026-01-01",
    time: "00:00",
    timeZone: "UTC",
  });
});

test("Monday-first calendar handles leap years and both month boundaries", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  expect(monthGrid("2026-02").offset).toBe(6);
  expect(monthGrid("2026-06").offset).toBe(0);
  expect(monthGrid("2026-02").days).toHaveLength(28);
  expect(monthGrid("2028-02").days.at(-1)).toBe("2028-02-29");
});

test("the 50 most recent completions exclude active and discarded sessions without sorting the source in place", () => {
  const records = Array.from({ length: 51 }, (_, i) => ({
    ...session(),
    id: String(i),
    startedAt: new Date(Date.UTC(2026, 1, i + 1)).toISOString(),
  }));
  const source: WorkoutSession[] = [
    ...records,
    { ...session(), status: "discarded" },
    { ...session(), status: "active" },
  ];
  const rows = historyRows(Object.freeze(source));
  expect(rows).toHaveLength(50);
  expect(rows[0]?.session.id).toBe("50");
  expect(rows.at(-1)?.session.id).toBe("1");
  expect(source[0]?.id).toBe("0");
});

test("one composite set counts once, with ordered parts and pauses before the next part", () => {
  const set = {
    ...freshSet(),
    done: true,
    structure: "restPause",
    segments: [
      { weight: 100.125, reps: 5, pauseSeconds: 0 },
      { weight: 95, reps: 3, pauseSeconds: 15 },
    ],
  };
  const s = session(set, freshSet());
  expect(historyRows([s])[0]).toMatchObject({ done: 1, skipped: 1 });
  expect(setResult(set, s.unit, "en")).toEqual([
    "100.125 lb × 5",
    "Pause 15 s → 95 lb × 3",
  ]);
});

test("independent tags, zero values and all four measurements survive localization", () => {
  const set = {
    ...freshSet(),
    done: true,
    kind: "warmup",
    role: "top",
    side: "left",
    amrap: true,
    weight: 0,
    reps: 5,
    distanceMeters: 2.125,
    durationSeconds: 40,
    rir: 0,
    rpe: 7.5,
  };
  expect(setLabels(set, "ru")).toEqual([
    "Разминка",
    "Топ",
    "Левая",
    "AMRAP",
    "RIR 0",
    "RPE 7,5",
  ]);
  expect(setResult(set, "kg", "ru")).toEqual(["0 кг × 5 · 40 с · 2,125 м"]);
  expect(
    setLabels(
      { ...set, role: "backoff", side: "right", structure: "myo" },
      "en",
    ),
  ).toEqual([
    "Warm-up",
    "Back-off",
    "Right",
    "AMRAP",
    "Myo-reps",
    "RIR 0",
    "RPE 7.5",
  ]);
  expect(setResult({ ...freshSet(), done: true, reps: 1 }, "kg", "en")).toEqual(
    ["1 rep"],
  );
});

test("skipped values and effort ratings are excluded from results", () => {
  const skipped = { ...freshSet(), weight: 35, reps: 12, rpe: 8, rir: 2 };
  expect(setResult(skipped, "kg", "ru")).toEqual([]);
  expect(setLabels(skipped, "en")).toEqual(["Working"]);
  expect(
    setResult(
      { ...skipped, segments: [{ weight: 35, reps: 12, pauseSeconds: 0 }] },
      "kg",
      "en",
    ),
  ).toEqual([]);
});
