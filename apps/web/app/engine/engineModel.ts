import type {
  EngineBook,
  EngineCard,
  EngineCommand,
  EngineSource,
  PlanItem,
  PlanGoal,
  PlanReference,
  RuleOptions,
} from "@enix/api-client";
import { basicStrategy } from "../programs/tier";

// Older decisions remain readable in history, including their original rule.
export const currentRule = "ENIX-PROG-02";

// The book may reflect a more recent downgrade than the profile in this tab.
export function proRules(pro: boolean, book?: EngineBook) {
  return pro && !book?.cards.some((card) => card.restricted);
}

export function restrictedCard(card: EngineCard, pro: boolean) {
  return (
    (card.decision === "open" || card.decision === "accepted") &&
    (card.restricted === true ||
      (!pro && !basicStrategy(card.options.strategy)))
  );
}

export const strategies = [
  "manual",
  "linear",
  "double",
  "percentage",
  "effort",
  "total",
  "custom",
] as const;
export type Metric = "minReps" | "minRir";
export type RuleForm = {
  itemId: string;
  gymId: string;
  strategy: string;
  maxStep: string;
  percent: string;
  total: string;
  threshold: string;
  metric: Metric;
};
export type InputKey = "maxStep" | "percent" | "total" | "threshold";
type Result = { options: RuleOptions | null; bad: InputKey[] };

export function ruleForm(
  item: PlanItem,
  unit: string,
  locale: "ru" | "en",
  gymId = "",
): RuleForm {
  const work = item.sets.filter((set) => set.kind === "work");
  return {
    itemId: item.id,
    gymId,
    strategy: item.strategy,
    maxStep: unit === "lb" ? "5" : locale === "ru" ? "2,5" : "2.5",
    percent: "5",
    total: String(work.reduce((sum, row) => sum + row.repsMax, 0) || ""),
    metric: "minReps",
    threshold: String(work[0]?.repsMax ?? ""),
  };
}

function read(text: string, low: number, high: number, digits = 0) {
  const source = text.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(source)) return null;
  if ((source.split(".")[1]?.length ?? 0) > digits) return null;
  const value = Number(source);
  return value >= low && value <= high ? value : null;
}

export function parseRule(form: RuleForm): Result {
  const bad: InputKey[] = [];
  const maxStep = read(form.maxStep, 0.001, 500, 3);
  if (maxStep === null) bad.push("maxStep");
  let percent = null,
    total = null,
    threshold = null,
    metric = null;
  if (form.strategy === "percentage") {
    percent = read(form.percent, 0.1, 100, 1);
    if (percent === null) bad.push("percent");
  } else if (form.strategy === "total") {
    total = read(form.total, 1, 11988);
    if (total === null) bad.push("total");
  } else if (form.strategy === "custom") {
    metric = form.metric;
    if (metric === "minReps") threshold = read(form.threshold, 1, 999);
    if (metric === "minRir") threshold = read(form.threshold, 0, 10, 1);
    if (threshold === null || !Number.isInteger(2 * threshold))
      bad.push("threshold");
  }
  const strategy = strategies.find((key) => key === form.strategy);
  if (maxStep === null || bad.length || !strategy)
    return { options: null, bad };
  return {
    options: { strategy, maxStep, percent, total, threshold, metric },
    bad,
  };
}

type Request =
  | { action: "mode"; mode: "manual" | "adaptive" }
  | {
      action: "evaluate";
      reference: PlanReference;
      itemId: string;
      gymId: string | null;
      options: RuleOptions;
    }
  | { action: "accept"; cardId: string; weight: number | null }
  | {
      action: "saveBase";
      cardId: string;
      weight: number;
      sourceRevision: number;
    }
  | { action: "reject"; cardId: string };

export function engineCommand(
  book: EngineBook,
  request: Request,
): EngineCommand {
  return {
    operationId: crypto.randomUUID(),
    baseRevision: book.revision,
    mode: null,
    reference: null,
    itemId: null,
    gymId: null,
    options: null,
    cardId: null,
    weight: null,
    ...request,
  };
}

export function currentCard(
  cards: EngineCard[],
  reference: PlanReference,
  itemId: string,
) {
  const active = cards.filter(
    (row) =>
      row.reference.programId === reference.programId &&
      row.reference.version === reference.version &&
      row.reference.slotId === reference.slotId &&
      row.itemId === itemId &&
      !row.expiredReason &&
      row.sessionId === null &&
      row.result.ruleVersion === currentRule &&
      (row.decision === "open" || row.decision === "accepted"),
  );
  // The capped list can include still-active accepted cards beyond recent decisions.
  return active.length === 1 ? active[0] : undefined;
}

export function matchesItem(card: EngineCard, item: PlanItem, unit: string) {
  const goals = item.sets.filter((g) => g.kind === "work");
  const saved = card.result.goals.filter((g) => g.kind === "work");
  return (
    card.itemId === item.id &&
    card.exerciseId === item.exerciseId &&
    card.unit === unit &&
    goals.length === saved.length &&
    goals.every((goal, i) => {
      const row = saved[i]!;
      return (
        row.id === goal.id &&
        row.weight === goal.weight &&
        row.repsMin === goal.repsMin &&
        row.repsMax === goal.repsMax &&
        row.rir === goal.rir &&
        row.rpe === goal.rpe
      );
    })
  );
}

export function currentForItem(
  book: EngineBook | undefined,
  reference: PlanReference,
  item: PlanItem,
  unit: string,
  pro: boolean,
) {
  if (book?.mode !== "adaptive") return null;
  const card = currentCard(book.cards, reference, item.id);
  return card &&
    matchesItem(card, item, unit) &&
    !restrictedCard(card, proRules(pro, book))
    ? card
    : null;
}

function inRange(goal: PlanGoal, reps: number | null | undefined) {
  return (
    reps != null &&
    Number.isInteger(reps) &&
    reps >= goal.repsMin &&
    reps <= goal.repsMax
  );
}

// Counted comes from the API. Never infer eligibility from a good-looking pair
// of numbers or count the same workout twice.
export function verifiedCount(card: EngineCard) {
  const { comparableCount, sources, goals, ruleVersion } = card.result;
  if (
    ruleVersion !== currentRule ||
    card.expiredReason ||
    (card.decision !== "open" && card.decision !== "accepted") ||
    (comparableCount !== 1 && comparableCount !== 2) ||
    sources.length > 2 ||
    new Set(sources.map((source) => source.sessionId)).size !== sources.length
  )
    return null;
  const counted = sources.filter((source) => source.counted === true);
  const work = goals.filter((goal) => goal.kind === "work");
  if (
    !work.length ||
    counted.length !== comparableCount ||
    !counted.every(
      (source) =>
        source.entryId === card.itemId &&
        source.unit === card.unit &&
        source.setIds.length === work.length &&
        work.every(
          (goal, i) =>
            source.setIds[i] === goal.id &&
            source.done[i] === true &&
            source.weights[i] === goal.weight &&
            inRange(goal, source.reps[i]),
        ),
    )
  )
    return null;
  return comparableCount;
}

function availableSteps(card: EngineCard): number[] {
  const { status, originalWeight, proposedWeight, availableWeights } =
    card.result;
  if (
    card.restricted ||
    status !== "suggest" ||
    originalWeight === null ||
    proposedWeight === null ||
    proposedWeight <= originalWeight
  )
    return [];
  // API masses have at most three decimals. Compare integer thousandths at a step boundary.
  const ceiling =
    Math.round(originalWeight * 1000) + Math.round(card.options.maxStep * 1000);
  return [...new Set(availableWeights)]
    .filter(
      (weight) =>
        weight > originalWeight &&
        weight <= proposedWeight &&
        Math.round(weight * 1000) <= ceiling,
    )
    .sort((a, b) => a - b);
}

export function weightChoices(card: EngineCard): number[] {
  return card.decision === "open" ? availableSteps(card) : [];
}

export function validTarget(card: EngineCard, weight: number | null) {
  const { status, originalWeight, proposedWeight, proposedReps } = card.result;
  const work = card.result.goals.filter((goal) => goal.kind === "work");
  if (
    card.restricted ||
    !card.gymId ||
    (card.decision === "accepted" && card.acceptedWeight !== weight) ||
    card.sessionId !== null ||
    verifiedCount(card) !== 2 ||
    status !== "suggest" ||
    proposedWeight === null ||
    originalWeight === null ||
    !proposedReps.length ||
    proposedReps.length !== work.length ||
    !work.every((goal, i) => inRange(goal, proposedReps[i])) ||
    weight === null ||
    !Number.isFinite(weight) ||
    weight <= 0
  )
    return false;
  if (originalWeight === proposedWeight) return weight === originalWeight;
  return availableSteps(card).includes(weight);
}

export function canAccept(card: EngineCard, weight: number | null) {
  return card.decision === "open" && validTarget(card, weight);
}

export function sameInputs(
  card: EngineCard,
  gymId: string | null,
  options: RuleOptions | null,
) {
  const saved = card.options;
  return (
    !!options &&
    gymId === card.gymId &&
    options.strategy === saved.strategy &&
    options.maxStep === saved.maxStep &&
    options.percent === saved.percent &&
    options.total === saved.total &&
    options.threshold === saved.threshold &&
    options.metric === saved.metric
  );
}

export function restoreForm(
  card: EngineCard,
  item: PlanItem,
  locale: "ru" | "en",
): RuleForm {
  const defaults = ruleForm(item, card.unit, locale, card.gymId ?? "");
  const { strategy, maxStep, percent, total, threshold, metric } = card.options;
  const format = (value: number) =>
    String(value).replace(".", locale === "ru" ? "," : ".");
  return {
    ...defaults,
    strategy,
    maxStep: format(maxStep),
    percent: percent === null ? defaults.percent : format(percent),
    total: total === null ? defaults.total : format(total),
    threshold: threshold === null ? defaults.threshold : format(threshold),
    metric: metric ?? defaults.metric,
  };
}

export function sourceFacts(row: EngineSource) {
  return row.setIds.map((id, i) =>
    row.done[i] === true
      ? {
          id,
          done: true as const,
          weight: row.weights[i] ?? null,
          reps: row.reps[i] ?? null,
          rir: row.rir[i] ?? null,
          rpe: row.rpe[i] ?? null,
        }
      : { id, done: false as const },
  );
}
