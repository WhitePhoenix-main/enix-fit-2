import type {
  Exercise,
  AppliedTarget,
  Library,
  Profile,
  ProgramPlan,
  ProgramView,
  PlanItem,
  PlanGoal,
  ProgramCommand,
  WorkoutCommand,
} from "@enix/api-client";
import { programText } from "../../../../packages/i18n/programs";
import { command, freshSet } from "../training/model";
import { localStart } from "../training/historyModel";
import { planSnapshot } from "./schedule";
import { draftValues } from "../engine/adjustments";

export type Template = "blank" | "body" | "cycle";
const uuid = () => crypto.randomUUID();

export function template(
  profile: Profile,
  library: Library,
  kind: Template,
): ProgramPlan {
  const t = programText[profile.locale];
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
      e.alternatives.find((id) => library.exercises.some((x) => x.id === id)) ??
      null,
    strategy: "manual",
    group: 0,
    restSeconds: 90,
    sets: [goal(), goal()],
  });
  const source =
    kind === "cycle"
      ? [["bench"], ["goblet"], ["dumbbellBench"], ["dumbbellCurl"]]
      : kind === "body"
        ? [
            ["squat", "kneePushup"],
            ["pushup", "squat"],
          ]
        : [[]];
  const names = kind === "cycle" ? [t.bench, t.lower, t.upper, t.arms] : [];
  const days = source.map((keys, i) => ({
    id: uuid(),
    name: String.fromCharCode(65 + i) + (names[i] ? " · " + names[i] : ""),
    weekday: kind === "body" ? [1, 4][i]! : null,
    items: keys.flatMap((key) => {
      const movement = byKey(key);
      return movement ? [item(movement)] : [];
    }),
  }));
  return {
    name: kind === "blank" ? "" : t[kind],
    mode: kind === "body" ? "fixed" : "floating",
    startOn: localStart(new Date(), profile.timeZone).date,
    timeZone: profile.timeZone,
    unit: profile.unit,
    blocks: [
      {
        id: uuid(),
        name: t.round + " 1",
        priorities: [],
        weeks: Array.from({ length: kind === "body" ? 4 : 1 }, () => ({
          weightDeltaPct: 0,
          deload: false,
        })),
        days,
      },
    ],
  };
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
export function plannedStart(
  profile: Profile,
  program: ProgramView,
  targets: AppliedTarget[] = [],
): WorkoutCommand {
  const slot = program.next;
  if (!slot || slot.status !== "pending") throw new Error("Missing session");
  const plan = planSnapshot(program, slot);
  const { reference, day } = plan;
  const values = draftValues(plan, targets);
  const entries = day.items.map(({ id, exerciseId, group, sets }, index) => ({
    id,
    exerciseId,
    group,
    notes: "",
    sets: sets.map((target, n) => ({
      ...freshSet(),
      ...values[index]![n]!,
      kind: target.kind,
    })),
  }));
  const request = command(profile, "start", {
    title: day.name,
    notes: "",
    entries,
    restUntil: null,
    restLeftMs: 0,
  });
  return {
    ...request,
    unit: program.plan.unit,
    timeZone: program.plan.timeZone,
    plan: reference,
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
