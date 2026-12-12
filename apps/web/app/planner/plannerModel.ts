import type {
  Library,
  PlannerRequest,
  PlannerPreview,
  Profile,
  ProgramView,
  PlanGoal,
} from "@enix/api-client";
import {
  libraryText,
  scheduleText,
  plannerText,
  type Locale,
} from "@enix/i18n";
import { firstDate, lastDate } from "../programs/builderModel";

export type PlannerForm = Omit<
  PlannerRequest,
  "minutes" | "programId" | "baseRevision" | "selectedIds" | "locale"
> & { minutes: string };
export type Failure =
  | "minutes"
  | "date"
  | "weekdays"
  | "frequency"
  | "priorities"
  | "selection"
  | "library"
  | "limit"
  | "invalid";
export type Checked =
  { request: PlannerRequest; error: null } | { request: null; error: Failure };
export type Review = { request: PlannerRequest; preview: PlannerPreview };
export const days = [1, 2, 3, 4, 5, 6, 7];
export const preferenceLimit = 100;

function pinned(program: ProgramView) {
  const { plan } = program,
    block = plan.blocks[0]!;
  return {
    mode: plan.mode,
    startOn: plan.startOn,
    timeZone: plan.timeZone,
    unit: plan.unit,
    cycleDays: block.days.length,
    weekdays:
      plan.mode === "fixed"
        ? block.days.map((day) => day.weekday!).sort((a, b) => a - b)
        : [],
  };
}
export function initialForm(
  profile: Profile,
  program: ProgramView | null,
  today: string,
): PlannerForm {
  return {
    goal: "strength",
    experience: "new",
    minutes: "45",
    frequency: 3,
    ...(program
      ? pinned(program)
      : {
          mode: "floating" as const,
          cycleDays: 3,
          weekdays: [1, 3, 5],
          startOn: today,
          unit: profile.unit,
          timeZone: profile.timeZone,
        }),
    gymId: null,
    equipment: [],
    priorities: program?.plan.blocks[0]?.priorities.slice() ?? [],
    preferredIds: [],
    excludedIds: [],
    excludedMovements: [],
  };
}

export function toggle<T>(values: T[], value: T) {
  return values.includes(value)
    ? values.filter((id) => id !== value)
    : [...values, value];
}
export function missingEquipment(
  request: PlannerRequest,
  library: Library,
  required: string[],
) {
  const gear =
    request.gymId === null
      ? request.equipment
      : library.gyms
          .find((g) => g.id === request.gymId)
          ?.items.map((i) => i.equipment);
  if (!gear) return [];
  const available = new Set(["none", ...gear]);
  return [...new Set(required)].filter((key) => !available.has(key));
}

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= firstDate &&
    value <= lastDate &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function unique<T>(items: T[]) {
  return new Set(items).size === items.length;
}

export function buildRequest(
  form: PlannerForm,
  profile: Profile,
  library: Library,
  program: ProgramView | null,
  selectedIds: string[],
): Checked {
  const invalid = (error: Failure): Checked => ({ request: null, error });
  if (library.userId !== profile.id) return invalid("library");
  const values = program ? { ...form, ...pinned(program) } : form;
  if (
    !["strength", "hypertrophy"].includes(values.goal) ||
    !["new", "regular", "experienced"].includes(values.experience) ||
    !["fixed", "floating"].includes(values.mode) ||
    !["kg", "lb"].includes(values.unit) ||
    !values.timeZone
  )
    return invalid("invalid");
  if (!validDate(values.startOn)) return invalid("date");
  const fixed = values.mode === "fixed";
  const weekdays = fixed ? [...values.weekdays].sort((a, b) => a - b) : [];
  if (
    fixed &&
    (!weekdays.length ||
      !unique(weekdays) ||
      weekdays.some((day) => !days.includes(day)))
  )
    return invalid("weekdays");
  const frequency = fixed ? weekdays.length : values.frequency;
  const cycleDays = fixed ? weekdays.length : values.cycleDays;
  if (!days.includes(frequency) || !days.includes(cycleDays))
    return invalid("frequency");
  const minutes = Number(values.minutes);
  if (!/^\d{1,3}$/.test(values.minutes.trim()) || minutes < 10 || minutes > 180)
    return invalid("minutes");
  const dict = libraryText[profile.locale];
  if (
    values.priorities.length > 3 ||
    !unique(values.priorities) ||
    values.priorities.some((key) => !Object.hasOwn(dict.muscles, key))
  )
    return invalid("priorities");
  const equipment = values.gymId === null ? values.equipment : [];
  if (values.gymId !== null && !library.gyms.some((g) => g.id === values.gymId))
    return invalid("library");
  if (
    !unique(equipment) ||
    equipment.some(
      (key) => key === "none" || !Object.hasOwn(dict.equipmentNames, key),
    ) ||
    !unique(values.excludedMovements) ||
    values.excludedMovements.some((key) => !Object.hasOwn(dict.movements, key))
  )
    return invalid("invalid");
  const available = new Set(library.exercises.map((e) => e.id));
  for (const list of [values.excludedIds, values.preferredIds]) {
    if (list.length > preferenceLimit) return invalid("limit");
    if (!unique(list) || list.some((id) => !available.has(id)))
      return invalid("library");
  }
  if (
    (!program && selectedIds.length) ||
    selectedIds.length > 504 ||
    !unique(selectedIds) ||
    selectedIds.some((id) => !id.trim() || id.length > 80)
  )
    return invalid("selection");
  return {
    error: null,
    request: {
      goal: values.goal,
      experience: values.experience,
      frequency,
      minutes,
      mode: values.mode,
      cycleDays,
      weekdays,
      startOn: values.startOn,
      unit: values.unit,
      timeZone: values.timeZone,
      locale: profile.locale,
      gymId: values.gymId,
      equipment: [...equipment],
      priorities: [...values.priorities],
      preferredIds: [...values.preferredIds],
      excludedIds: [...values.excludedIds],
      excludedMovements: [...values.excludedMovements],
      programId: program?.id ?? null,
      baseRevision: program?.revision ?? 0,
      selectedIds: [...selectedIds].sort(),
    },
  };
}

export function sameRequest(a: PlannerRequest, b: PlannerRequest | null) {
  // Both snapshots come from buildRequest with a fixed key order. Preserve option ordering.
  return b !== null && JSON.stringify(a) === JSON.stringify(b);
}
export function canEdit(
  owner: string,
  review: Review,
  current: PlannerRequest | null,
) {
  const { request, preview } = review;
  if (
    preview.userId !== owner ||
    !sameRequest(request, current) ||
    !preview.draft ||
    preview.issues.some((issue) => issue.blocking)
  )
    return false;
  if (request.programId === null) return request.selectedIds.length === 0;
  const known = new Set(preview.patches.map((p) => p.id));
  return (
    request.selectedIds.length > 0 &&
    request.selectedIds.every((id) => known.has(id))
  );
}
export function message(
  dict: Record<string, string>,
  key: string,
  fallback = key,
) {
  return Object.hasOwn(dict, key) ? (dict[key] ?? fallback) : fallback;
}

export function duration(seconds: number, locale: Locale, delta = false) {
  const t = plannerText[locale];
  const m = Math.floor(Math.abs(seconds) / 60),
    s = Math.abs(seconds) % 60;
  return (
    (seconds < 0 ? "−" : delta && seconds > 0 ? "+" : "") +
    [
      m > 0 && m + " " + t.min,
      (s > 0 || !m) && s + " " + scheduleText[locale].seconds,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function goalRows(sets: PlanGoal[], locale: Locale, unit: "kg" | "lb") {
  const t = scheduleText[locale];
  const rows: Array<{ title: string; count: number }> = [];
  for (const set of sets) {
    const repRange =
      set.repsMin === set.repsMax
        ? String(set.repsMin)
        : set.repsMin + "–" + set.repsMax;
    const title = [
      t[set.kind],
      repRange + " " + t.reps,
      set.weight !== null && set.weight.toLocaleString(locale) + " " + t[unit],
      set.rir !== null && "RIR " + set.rir.toLocaleString(locale),
      set.rpe !== null && "RPE " + set.rpe.toLocaleString(locale),
    ]
      .filter(Boolean)
      .join(" · ");
    const last = rows.at(-1);
    if (last?.title === title) last.count++;
    else rows.push({ title, count: 1 });
  }
  return rows;
}
