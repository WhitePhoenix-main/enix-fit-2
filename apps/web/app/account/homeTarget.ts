import type {
  AppliedTarget,
  Exercise,
  Library,
  PlanSnapshot,
  ProgramView,
  WorkoutSession,
  WorkoutSet,
} from "@enix/api-client";
import { homeText, libraryText, workoutText, type Locale } from "@enix/i18n";
import { plannedData } from "../programs/model";
import { planSnapshot } from "../programs/schedule";
import { setResult } from "../training/historyModel";
import { previous } from "../training/model";

type Unit = ProgramView["plan"]["unit"];

function compact(
  weight: number | null,
  reps: string[],
  unit: Unit,
  locale: Locale,
) {
  const t = workoutText[locale];
  const first = reps[0]!;
  const same = reps.every((rep) => rep === first);
  const counts = same
    ? reps.length === 1
      ? first
      : reps.length + " × " + first
    : reps.slice(0, 3).join(" / ") + (reps.length > 3 ? " / …" : "");
  if (weight === null)
    return (
      counts + " " + (same && first === "1" ? homeText[locale].rep : t.reps)
    );
  const mass =
    weight.toLocaleString(locale, { useGrouping: false }) + " " + t[unit];
  return mass + (reps.length === 1 ? " × " : " · ") + counts;
}

function lastResult(
  rows: (WorkoutSet | undefined)[],
  unit: Unit,
  locale: Locale,
) {
  const first = rows[0];
  if (!first) return null;
  if (first.durationSeconds !== null || first.distanceMeters !== null)
    return setResult(first, unit, locale)[0] ?? null;
  const reps: string[] = [];
  for (const row of rows) {
    if (
      !row ||
      row.weight !== first.weight ||
      row.reps === null ||
      row.durationSeconds !== null ||
      row.distanceMeters !== null
    )
      break;
    reps.push(String(row.reps));
  }
  return reps.length ? compact(first.weight, reps, unit, locale) : null;
}

function comparable(
  plan: PlanSnapshot,
  exercise: Exercise,
  unit: Unit,
  history: readonly WorkoutSession[],
  target?: AppliedTarget,
) {
  if (!history.length) return [];
  const data = plannedData(plan, target ? [target] : []);
  const entry = data.entries[0]!;
  const { version, ru, en, load, equipment, primary, secondary } = exercise;
  const snapshots = [
    {
      entryId: entry.id,
      exerciseId: exercise.id,
      version,
      ru: ru.name,
      en: en.name,
      load,
      equipment,
      primary,
      secondary,
    },
  ];
  const earlier = history
    .filter(
      (session) =>
        session.status === "completed" &&
        session.finishedAt !== null &&
        Date.parse(session.finishedAt) >= Date.parse(session.startedAt),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return previous(earlier, { data, unit, plan, snapshots }, entry);
}

/** accepted contains the decisions already scoped to this slot by forNext. */
export function homeTarget(
  program: ProgramView,
  library: Library,
  accepted: readonly AppliedTarget[],
  history: readonly WorkoutSession[],
  locale: Locale,
) {
  const slot = program.next;
  if (!slot || slot.status !== "pending") return null;
  let plan: PlanSnapshot;
  try {
    plan = planSnapshot(program, slot);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  const item = plan.day.items[0];
  if (!item || plan.day.id !== slot.dayId) return null;
  const exercise = library.exercises.find((e) => e.id === item.exerciseId);
  const start = Math.max(
    0,
    item.sets.findIndex((g) => g.kind === "work"),
  );
  const first = item.sets[start];
  if (!exercise || !first) return null;

  const { unit } = program.plan;
  const reps =
    first.repsMin === first.repsMax
      ? String(first.repsMin)
      : first.repsMin + "–" + first.repsMax;
  const group: string[] = [];
  for (const goal of item.sets.slice(start)) {
    if (
      goal.kind !== first.kind ||
      goal.weight !== first.weight ||
      goal.repsMin !== first.repsMin ||
      goal.repsMax !== first.repsMax
    )
      break;
    group.push(reps);
  }
  const original = compact(first.weight, group, unit, locale);
  const work = item.sets.filter((g) => g.kind === "work");
  const [target, duplicate] = accepted.filter((a) => a.itemId === item.id);
  const applied =
    !plan.deload &&
    target &&
    !duplicate &&
    first.kind === "work" &&
    first.weight !== null &&
    first.weight > 0 &&
    Number.isFinite(target.weight) &&
    target.weight > 0 &&
    target.reps.length === work.length &&
    work.every((goal, i) => {
      const value = target.reps[i]!;
      return (
        Number.isInteger(value) &&
        value >= goal.repsMin &&
        value <= goal.repsMax
      );
    });
  const prior = comparable(
    plan,
    exercise,
    unit,
    history,
    applied ? target : undefined,
  ).slice(start, start + group.length);
  const loads = libraryText[locale].loads;
  return {
    name: exercise[locale].name,
    goal: applied
      ? compact(target.weight, target.reps.map(String), unit, locale)
      : first.kind === "warmup"
        ? workoutText[locale].warmup + " · " + original
        : original,
    original: applied ? original : null,
    previous: lastResult(prior, unit, locale),
    load:
      exercise.load === "total" && !exercise.equipment.includes("dumbbell")
        ? null
        : (loads[exercise.load as keyof typeof loads] ?? null),
  };
}
