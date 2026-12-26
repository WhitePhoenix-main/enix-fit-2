import { expect, test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkoutSession, WorkoutSet } from "@enix/api-client";
import { freshSet } from "../../apps/web/app/training/model";
import { SessionDetails } from "../../apps/web/app/training/History";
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

test("S03 shows each pending draft only in the comparison, without turning it into a result", () => {
  const draft = { ...freshSet(), weight: 40, reps: 8, rir: 0 };
  const local: WorkoutSession = {
    ...session(draft),
    status: "active",
    finishedAt: null,
    unit: "kg",
  };
  const remote = structuredClone(local);
  Object.assign(remote.data.entries[0]!.sets[0]!, {
    weight: 60,
    reps: 6,
    rir: null,
    rpe: 8,
  });
  const compare = (record: WorkoutSession) =>
    renderToStaticMarkup(
      createElement(SessionDetails, {
        session: record,
        locale: "ru",
        view: "conflict",
      }),
    );
  for (const [record, value, effort] of [
    [local, "40 кг × 8", "RIR 0"],
    [remote, "60 кг × 6", "RPE 8"],
  ] as const) {
    const markup = compare(record);
    expect(markup).toContain(`data-conflict-draft="${draft.id}"`);
    expect(markup).toContain('data-done="false"');
    expect(markup).toContain("Черновик");
    expect(markup).toContain(value);
    expect(markup).toContain(effort);
    expect(markup).not.toContain("Пропущен");
    expect(record.data.entries[0]!.sets[0]!.done).toBe(false);
  }
  const completed = session(draft);
  expect(compare(completed)).toContain("Пропущен · Черновик");
  const skipped = structuredClone(local);
  skipped.data.entries[0]!.sets[0]!.skipped = true;
  expect(compare(skipped)).toContain("Пропущен · Черновик");
  expect(compare(skipped)).toContain("40 кг × 8");
  const normal = renderToStaticMarkup(
    createElement(SessionDetails, {
      session: completed,
      locale: "ru",
    }),
  );
  expect(normal).toContain("Пропущен");
  expect(normal).not.toContain("data-conflict-draft");
  expect(normal).not.toContain("40 lb");
  expect(normal).not.toContain("RIR 0");
  expect(historyRows([completed])[0]).toMatchObject({ done: 0, skipped: 1 });
});

test("S03 preserves segments, time, distance and notes in draft comparisons alongside real sets", () => {
  const record = session(
    { ...freshSet(), weight: 50, reps: 9, done: true },
    {
      ...freshSet(),
      structure: "restPause",
      rpe: 8.5,
      notes: "Pending",
      segments: [
        { weight: 52.125, reps: 6, pauseSeconds: 0 },
        { weight: 47, reps: 2, pauseSeconds: 10 },
      ],
    },
    { ...freshSet(), durationSeconds: 12, distanceMeters: 80.5 },
  );
  const html = renderToStaticMarkup(
    createElement(SessionDetails, {
      session: { ...record, status: "paused", finishedAt: null },
      locale: "en",
      view: "conflict",
    }),
  );
  expect(html.match(/data-conflict-draft=/g)).toHaveLength(2);
  expect(html.match(/data-done="true"/g)).toHaveLength(1);
  for (const value of [
    "Draft",
    "50 lb × 9",
    "52.125 lb × 6",
    "Pause 10 s → 47 lb × 2",
    "RPE 8.5",
    "Pending",
    "12 s · 80.5 m",
  ])
    expect(html).toContain(value);
});
