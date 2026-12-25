import type {
  Exercise,
  AppliedTarget,
  Library,
  Profile,
  ProgramPlan,
  ProgramView,
  PlanItem,
  PlanGoal,
  PlanSnapshot,
  ProgramCommand,
  WorkoutCommand,
  WorkoutData,
} from "@enix/api-client";
import { programText } from "../../../../packages/i18n/programs";
import { command, freshSet } from "../training/model";
import { localStart } from "../training/historyModel";
import { planSnapshot } from "./schedule";
import { draftValues } from "../engine/adjustments";

export const examples = {
  cycle: {
    days: [["bench"], ["goblet"], ["dumbbellBench"], ["dumbbellCurl"]],
    fixed: false,
    gear: ["barbell", "bench", "dumbbell"],
  },
  body: {
    days: [
      ["squat", "kneePushup"],
      ["pushup", "squat"],
    ],
    fixed: true,
    gear: [],
  },
  dumbbells: {
    days: [
      ["goblet", "dumbbellCurl"],
      ["pushup", "goblet"],
    ],
    fixed: false,
    gear: ["dumbbell"],
  },
  barbell: {
    days: [
      ["bench", "squat"],
      ["squat", "barbellCurl"],
    ],
    fixed: true,
    gear: ["barbell", "bench"],
  },
} as const;
export type Example = keyof typeof examples;
export type Template = "blank" | Example;
export const exampleKeys = Object.keys(examples) as Example[];
const uuid = () => crypto.randomUUID();

export function template(
  profile: Profile,
  library: Library,
  kind: Template,
): ProgramPlan {
  const t = programText[profile.locale];
  const example = kind === "blank" ? null : examples[kind];
  const equipment = new Set<string>(["none", ...(example?.gear ?? [])]);
  const goal = (): PlanGoal => ({
    id: uuid(),
    kind: "work",
    weight: null,
    repsMin: 8,
    repsMax: 12,
    rir: null,
    rpe: null,
  });
  const byKey = (key: string) =>
    library.exercises.find((item) => item.media === key && !item.custom);
  const item = (e: Exercise): PlanItem => ({
    id: uuid(),
    exerciseId: e.id,
    alternativeId:
      e.alternatives.find((id) =>
        library.exercises.some(
          (x) => x.id === id && x.equipment.every((key) => equipment.has(key)),
        ),
      ) ?? null,
    strategy: "manual",
    group: 0,
    restSeconds: 90,
    sets: [goal(), goal()],
  });
  const source: readonly (readonly string[])[] = example?.days ?? [[]];
  const names = kind === "cycle" ? [t.bench, t.lower, t.upper, t.arms] : [];
  const days = source.map((keys, i) => ({
    id: uuid(),
    name: String.fromCharCode(65 + i) + (names[i] ? " · " + names[i] : ""),
    weekday: example?.fixed ? [1, 4][i]! : null,
    items: keys.flatMap((key) => {
      const movement = byKey(key);
      return movement ? [item(movement)] : [];
    }),
  }));
  return {
    name: kind === "blank" ? "" : t[kind],
    mode: example?.fixed ? "fixed" : "floating",
    startOn: localStart(new Date(), profile.timeZone).date,
    timeZone: profile.timeZone,
    unit: profile.unit,
    blocks: [
      {
        id: uuid(),
        name: t.round + " 1",
        priorities: [],
        weeks: Array.from({ length: example?.fixed ? 4 : 1 }, () => ({
          weightDeltaPct: 0,
          deload: false,
        })),
        days,
      },
    ],
  };
}
// Repeated preview requests have stable identifiers. New copies need their own
// identities. Edits keep the existing schedule and item references intact.
export function editablePreview(
  preview: ProgramPlan,
  original: ProgramView | null,
) {
  const plan = structuredClone(preview);
  if (original) return plan;
  for (const block of plan.blocks) {
    block.id = uuid();
    for (const day of block.days) {
      day.id = uuid();
      for (const item of day.items) {
        item.id = uuid();
        for (const goal of item.sets) goal.id = uuid();
      }
    }
  }
  return plan;
}

export function editCommand(
  program: ProgramView | null,
  action: ProgramCommand["action"],
  plan: ProgramPlan | null = null,
  slotId: string | null = null,
  date: string | null = null,
): ProgramCommand {
  return {
    action,
    operationId: uuid(),
    programId: program?.id ?? null,
    baseRevision: program?.revision ?? 0,
    plan,
    slotId,
    date,
  };
}
// A preview must show the exact same rows as a start without issuing a command.
export function plannedData(
  plan: PlanSnapshot,
  targets: AppliedTarget[] = [],
): WorkoutData {
  const { day } = plan;
  const values = draftValues(plan, targets);
  const entries = day.items.map(({ id, exerciseId, group, sets }, index) => ({
    id,
    exerciseId,
    group,
    notes: "",
    sets: sets.map((target, n) => ({
      ...freshSet(target.id),
      ...values[index]![n]!,
      kind: target.kind,
    })),
  }));
  return {
    title: day.name,
    notes: "",
    entries,
    restUntil: null,
    restLeftMs: 0,
  };
}
export function plannedStart(
  profile: Profile,
  program: ProgramView,
  targets: AppliedTarget[] = [],
): WorkoutCommand {
  const slot = program.next;
  if (!slot || slot.status !== "pending") throw new Error("Missing session");
  const plan = planSnapshot(program, slot);
  const request = command(profile, "start", plannedData(plan, targets));
  return {
    ...request,
    unit: program.plan.unit,
    timeZone: program.plan.timeZone,
    plan: plan.reference,
    ...(targets.length ? { adjustmentIds: targets.map((t) => t.cardId) } : {}),
  };
}
export function targetLabel(goal: PlanGoal, unit: string, locale: "ru" | "en") {
  const weight =
    goal.weight == null
      ? ""
      : goal.weight.toLocaleString(locale) +
        " " +
        (unit === "kg" && locale === "ru" ? "кг" : unit) +
        " × ";
  const reps =
    goal.repsMin === goal.repsMax
      ? String(goal.repsMin)
      : goal.repsMin + "–" + goal.repsMax;
  return [
    weight +
      reps +
      (goal.weight === null ? (locale === "ru" ? " повт." : " reps") : ""),
    goal.rir !== null ? "RIR " + goal.rir.toLocaleString(locale) : "",
    goal.rpe !== null ? "RPE " + goal.rpe.toLocaleString(locale) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
