import { describe, expect, it } from "vitest";
import type { WorkoutSet } from "@enix/api-client";
import {
  editSet,
  readSet,
  canMarkDone,
  chooseStructure,
  emptyPart,
} from "../../apps/web/app/training/setForm";

const blank: WorkoutSet = {
  id: "8d3e2ac6-03d7-47a5-a031-c2fbac84c42b",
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
const input = editSet(blank, "ru");

describe("regular set", () => {
  it("keeps a blank draft separate from a completed effort", () => {
    expect(readSet(input, "total", false)).toEqual({ ok: true, value: blank });
    expect(readSet(input, "total", true)).toEqual({
      ok: false,
      errors: { reps: "result" },
    });
    expect(canMarkDone(blank, "total")).toBe(false);
    expect(canMarkDone({ ...blank, weight: 55 }, "total")).toBe(false);
  });
  it("preserves zero RIR, optional RPE, source units and independently combined tags", () => {
    const form = {
      ...input,
      weight: "82,125",
      reps: "8",
      rir: "0",
      kind: "warmup",
      role: "top",
      amrap: true,
      side: "left",
      notes: "Факт\n8 повторений",
    };
    const saved = readSet(form, "perDumbbell", true);
    expect(saved).toEqual({
      ok: true,
      value: {
        ...blank,
        weight: 82.125,
        reps: 8,
        rir: 0,
        kind: "warmup",
        role: "top",
        side: "left",
        amrap: true,
        notes: form.notes,
        done: true,
      },
    });
    if (!saved.ok) throw Error("Expected a complete set");
    expect(editSet(saved.value, "ru").weight).toBe("82,125");
    expect(editSet(saved.value, "en").weight).toBe("82.125");
    expect(readSet(editSet(saved.value, "en"), "perDumbbell", false)).toEqual(
      saved,
    );
  });
  it("requires a weight only for completed weighted reps", () => {
    const draft = { ...blank, reps: 8 };
    for (const load of ["total", "perDumbbell", "added", "assisted"]) {
      expect(readSet({ ...input, reps: "8" }, load, false)).toEqual({
        ok: true,
        value: draft,
      });
      expect(readSet({ ...input, reps: "8" }, load, true)).toEqual({
        ok: false,
        errors: { weight: "requiredWeight" },
      });
      expect(canMarkDone(draft, load)).toBe(false);
      expect(canMarkDone({ ...draft, weight: 0 }, load)).toBe(true);
      expect(canMarkDone({ ...blank, durationSeconds: 1 }, load)).toBe(true);
      expect(canMarkDone({ ...blank, distanceMeters: 0.001 }, load)).toBe(true);
    }
    expect(canMarkDone(draft, "bodyweight")).toBe(true);
    expect(canMarkDone({ ...draft, weight: 0 }, "bodyweight")).toBe(false);
  });
  it("permits exact upper and lower boundaries", () => {
    expect(
      readSet(
        {
          ...input,
          weight: "99999.999",
          reps: "9999",
          durationSeconds: "86400",
          distanceMeters: "999999,999",
          rir: "10",
          rpe: "1",
          notes: "x".repeat(400),
        },
        "total",
        true,
      ).ok,
    ).toBe(true);
    expect(
      readSet(
        {
          ...input,
          weight: "0",
          reps: "1",
          durationSeconds: "1",
          distanceMeters: ",001",
          rir: "0,5",
          rpe: "10",
        },
        "added",
        true,
      ).ok,
    ).toBe(true);
  });
  it("localizes invalid field keys and never drops bad input when saving a draft", () => {
    const invalid = {
      ...input,
      weight: "100000",
      reps: "0",
      durationSeconds: "86401",
      distanceMeters: "0",
      rir: "0.1",
      rpe: "0.5",
      notes: "x".repeat(401),
    };
    for (const done of [false, true]) {
      expect(readSet(invalid, "total", done)).toEqual({
        ok: false,
        errors: {
          weight: "weight",
          reps: "reps",
          durationSeconds: "durationSeconds",
          distanceMeters: "distanceMeters",
          rir: "rir",
          rpe: "rpe",
          notes: "notes",
        },
      });
    }
    expect(invalid.reps).toBe("0");
    expect(
      readSet({ ...input, notes: "before\u0000after" }, "total", false).ok,
    ).toBe(false);
  });
  it("rejects alternate numeric syntaxes, fractions of reps and excessive precision", () => {
    for (const weight of [
      "-1",
      "+1",
      "1e2",
      "0xff",
      "1 2",
      "7.0001",
      "2,,5",
      "Infinity",
      "NaN",
    ]) {
      expect(
        readSet({ ...input, weight, reps: "1" }, "assisted", true).ok,
        weight,
      ).toBe(false);
    }
    for (const reps of ["2.0", "1,5", "10000", "-2", "1e2"])
      expect(readSet({ ...input, reps }, "bodyweight", true).ok, reps).toBe(
        false,
      );
  });
});

describe("compound sets", () => {
  const first = { weight: 72.5, reps: 9, pauseSeconds: 0 };
  const second = { weight: 55, reps: 6, pauseSeconds: 3600 };
  const compound = {
    ...blank,
    structure: "drop",
    done: true,
    segments: [first, second],
  };
  it.each(["drop", "restPause", "myo"])(
    "round-trips %s with no base totals",
    (structure) => {
      const actual = {
        ...compound,
        structure,
        role: "backoff",
        side: "right",
        amrap: true,
        rir: 0,
        rpe: 9.5,
      };
      const form = editSet(actual, "ru");
      expect(readSet(form, "total", false)).toEqual({
        ok: true,
        value: actual,
      });
      expect(canMarkDone({ ...actual, done: false }, "total")).toBe(true);
      expect(canMarkDone({ ...actual, weight: 10 }, "total")).toBe(false);
      expect(canMarkDone({ ...actual, structure: "regular" }, "total")).toBe(
        false,
      );
    },
  );
  it("switches structures without resetting hidden inputs or duplicating measures", () => {
    const regular = {
      ...input,
      weight: "72,5",
      reps: "9",
      durationSeconds: "45",
      distanceMeters: "100",
    };
    const drop = chooseStructure(regular, "drop");
    expect(drop.segments[0]).toEqual({
      weight: "72,5",
      reps: "9",
      pauseSeconds: "0",
    });
    drop.segments[1] = { weight: "55", reps: "6", pauseSeconds: "3600" };
    expect(readSet(drop, "total", true)).toEqual({ ok: true, value: compound });
    const reverse = chooseStructure(drop, "regular");
    expect(readSet(reverse, "total", true)).toEqual({
      ok: true,
      value: {
        ...blank,
        weight: 72.5,
        reps: 9,
        durationSeconds: 45,
        distanceMeters: 100,
        done: true,
      },
    });
    expect(chooseStructure(reverse, "drop")).toEqual(drop);
  });
  it("allows incomplete draft lists and validates the exact failing segment", () => {
    const form = {
      ...input,
      structure: "myo",
      segments: [{ ...emptyPart(), reps: "10" }, emptyPart()],
    };
    expect(readSet(form, "total", false)).toEqual({
      ok: true,
      value: {
        ...blank,
        structure: "myo",
        segments: [{ weight: null, reps: 10, pauseSeconds: 0 }],
      },
    });
    expect(readSet(form, "total", true)).toEqual({
      ok: false,
      errors: {
        "segments.0.weight": "requiredWeight",
        "segments.1.weight": "requiredWeight",
        "segments.1.reps": "reps",
      },
    });
    form.segments[1] = { weight: "", reps: "5", pauseSeconds: "3601" };
    expect(readSet(form, "bodyweight", true)).toEqual({
      ok: false,
      errors: { "segments.1.pauseSeconds": "pauseSeconds" },
    });
    form.segments[1].pauseSeconds = "2";
    expect(readSet(form, "bodyweight", true).ok).toBe(true);
  });
  it("requires 2–12 populated segments to complete a set", () => {
    for (const count of [0, 1, 2, 12, 13]) {
      const set = { ...compound, segments: Array(count).fill(first) };
      expect(canMarkDone(set, "total"), String(count)).toBe(
        count >= 2 && count <= 12,
      );
    }
  });
});
