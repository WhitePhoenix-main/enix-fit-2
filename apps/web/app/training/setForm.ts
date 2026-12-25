import type { PlanGoal, WorkoutSegment, WorkoutSet } from "@enix/api-client";
type Measure =
  "weight" | "reps" | "durationSeconds" | "distanceMeters" | "rir" | "rpe";
export type Part = Record<keyof WorkoutSegment, string>;
export type SetForm = Omit<WorkoutSet, Measure | "segments"> &
  Record<Measure, string> & { segments: Part[] };
type Issue =
  | Measure
  | "pauseSeconds"
  | "result"
  | "requiredWeight"
  | "notes"
  | "segments"
  | "invalid";
export type Errors = Record<string, Issue>;
type Result = { ok: true; value: WorkoutSet } | { ok: false; errors: Errors };
export const MAX_PARTS = 12;

export type EffortGoal = Pick<PlanGoal, "rir" | "rpe">;

// Use the original row, not live input. Entering a value must never move its field.
export function editorContext(set: WorkoutSet, goal?: EffortGoal) {
  const primary =
    goal?.rir == null &&
    (goal?.rpe != null || (set.rir === null && set.rpe !== null))
      ? "rpe"
      : "rir";
  const secondary = primary === "rir" ? "rpe" : "rir";
  const timed = set.durationSeconds !== null || set.distanceMeters !== null;
  const expanded =
    set.structure !== "regular" ||
    set.role !== "normal" ||
    set.side !== "both" ||
    set.amrap ||
    set[secondary] !== null ||
    !!set.notes.trim();
  return { primary, secondary, timed, expanded } as const;
}

export function hasHiddenError(
  errors: Errors,
  context: ReturnType<typeof editorContext>,
) {
  return !!(
    errors.options ||
    errors.notes ||
    errors[context.secondary] ||
    (!context.timed && (errors.durationSeconds || errors.distanceMeters))
  );
}

export function editSet(set: WorkoutSet, locale: "ru" | "en"): SetForm {
  function format(x: number | null) {
    const text = x === null ? "" : String(x);
    return locale === "ru" ? text.replace(".", ",") : text;
  }
  return {
    ...set,
    weight: format(set.weight),
    reps: format(set.reps),
    durationSeconds: format(set.durationSeconds),
    distanceMeters: format(set.distanceMeters),
    rir: format(set.rir),
    rpe: format(set.rpe),
    segments: set.segments.map((part) => ({
      weight: format(part.weight),
      reps: format(part.reps),
      pauseSeconds: format(part.pauseSeconds),
    })),
  };
}

export function emptyPart(): Part {
  return { weight: "", reps: "", pauseSeconds: "0" };
}

// Keep both sets of inputs while switching. Only the visible structure is submitted.
export function chooseStructure(form: SetForm, structure: string): SetForm {
  const next = { ...form, structure };
  if (structure !== "regular" && !form.segments.length) {
    next.segments = [
      { weight: form.weight, reps: form.reps, pauseSeconds: "0" },
      emptyPart(),
    ];
  }
  if (
    structure === "regular" &&
    !form.weight &&
    !form.reps &&
    form.segments[0]
  ) {
    next.weight = form.segments[0].weight;
    next.reps = form.segments[0].reps;
  }
  return next;
}

const limits = {
  weight: [0, 99999.999],
  reps: [1, 9999],
  durationSeconds: [1, 86400],
  distanceMeters: [0.001, 999999.999],
  rir: [0, 10],
  rpe: [1, 10],
  pauseSeconds: [0, 3600],
} as const;

export function readSet(
  form: SetForm,
  load: string,
  markDone: boolean,
): Result {
  const errors: Errors = {};
  const done = form.done || markDone;
  const weighted = load !== "bodyweight";
  function read(
    value: string,
    field: keyof typeof limits,
    path: string = field,
  ) {
    const raw = value.trim();
    if (!raw) return null;
    const [min, max] = limits[field];
    const integer =
      field === "reps" ||
      field === "durationSeconds" ||
      field === "pauseSeconds";
    const pattern = integer ? /^\d+$/ : /^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/;
    const n = Number(raw.replace(",", "."));
    if (
      !pattern.test(raw) ||
      n < min ||
      n > max ||
      ((field === "rir" || field === "rpe") && !Number.isInteger(2 * n))
    ) {
      errors[path] = field;
      return null;
    }
    return n;
  }
  const result: WorkoutSet = {
    ...form,
    done,
    weight: null,
    reps: null,
    durationSeconds: null,
    distanceMeters: null,
    rir: read(form.rir, "rir"),
    rpe: read(form.rpe, "rpe"),
    segments: [],
  };
  if (
    !["work", "warmup"].includes(form.kind) ||
    !["both", "left", "right"].includes(form.side) ||
    !["normal", "top", "backoff"].includes(form.role) ||
    !["regular", "drop", "restPause", "myo"].includes(form.structure)
  )
    errors.options = "invalid";
  if (
    form.notes.length > 400 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(form.notes)
  )
    errors.notes = "notes";

  if (form.structure === "regular") {
    result.reps = read(form.reps, "reps");
    result.durationSeconds = read(form.durationSeconds, "durationSeconds");
    result.distanceMeters = read(form.distanceMeters, "distanceMeters");
    if (weighted) result.weight = read(form.weight, "weight");
    if (
      done &&
      !form.reps.trim() &&
      !form.durationSeconds.trim() &&
      !form.distanceMeters.trim()
    )
      errors.reps = "result";
    if (done && weighted && result.reps !== null && !form.weight.trim())
      errors.weight = "requiredWeight";
  } else {
    for (const [i, row] of form.segments.entries()) {
      if (
        !done &&
        !row.reps.trim() &&
        !row.weight.trim() &&
        (!row.pauseSeconds.trim() || row.pauseSeconds.trim() === "0")
      )
        continue;
      const key = `segments.${i}.`;
      const reps = read(row.reps, "reps", key + "reps");
      const weight = weighted
        ? read(row.weight, "weight", key + "weight")
        : null;
      const pauseSeconds =
        read(row.pauseSeconds, "pauseSeconds", key + "pauseSeconds") ?? 0;
      if (reps === null) errors[key + "reps"] = "reps";
      else result.segments.push({ reps, weight, pauseSeconds });
      if (done && weighted && !row.weight.trim())
        errors[key + "weight"] = "requiredWeight";
    }
    if (form.segments.length > MAX_PARTS || (done && form.segments.length < 2))
      errors.segments = "segments";
  }
  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, value: result };
}

export function canMarkDone(set: WorkoutSet, load: string): boolean {
  // The quick action changes only 'done'. Reject incompatible stale fields rather
  // than letting normalization hide them from validation.
  if (
    load === "bodyweight" &&
    (set.weight !== null || set.segments.some((s) => s.weight !== null))
  )
    return false;
  if (
    set.structure === "regular"
      ? set.segments.length > 0
      : [set.weight, set.reps, set.durationSeconds, set.distanceMeters].some(
          (x) => x !== null,
        )
  )
    return false;
  return readSet(editSet(set, "en"), load, true).ok;
}
