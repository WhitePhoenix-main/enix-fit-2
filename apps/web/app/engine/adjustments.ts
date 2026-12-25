import type {
  AppliedTarget,
  EngineBook,
  EngineCard,
  PlanSnapshot,
  ProgramView,
} from "@enix/api-client";
import { planSnapshot } from "../programs/schedule";
import { currentRule, validTarget, canAccept } from "./engineModel";
import { basicStrategy } from "../programs/tier";

export type SavedTargets = {
  revision: number;
  items: {
    programId: string;
    version: number;
    slotId: string;
    exerciseId: string;
    unit: string;
    // Older encrypted snapshots have no strategy. Use them only with Pro.
    strategy?: string;
    target: AppliedTarget;
  }[];
};

// Keep only explicit decisions required to seed drafts on a prepared device.
export function acceptedOnly(book: EngineBook): SavedTargets {
  return {
    revision: book.revision,
    items:
      book.mode === "adaptive"
        ? book.cards.flatMap((card) => {
            if (
              card.decision !== "accepted" ||
              card.acceptedWeight == null ||
              !validTarget(card, card.acceptedWeight)
            )
              return [];
            return [
              {
                ...card.reference,
                exerciseId: card.exerciseId,
                unit: card.unit,
                strategy: card.options.strategy,
                target: {
                  cardId: card.id,
                  itemId: card.itemId,
                  ruleVersion: card.result.ruleVersion,
                  weight: card.acceptedWeight,
                  reps: card.result.proposedReps,
                },
              },
            ];
          })
        : [],
  };
}

export function forNext(
  program: ProgramView,
  saved?: SavedTargets,
  pro = false,
): AppliedTarget[] {
  const slot = program.next;
  if (!saved || !slot || slot.status !== "pending") return [];
  const plan = planSnapshot(program, slot);
  if (plan.deload) return [];
  return plan.day.items.flatMap((item) => {
    const decisions = saved.items.filter(
      (d) =>
        d.programId === program.id &&
        d.slotId === slot.id &&
        d.version === program.version &&
        d.target.itemId === item.id &&
        d.exerciseId === item.exerciseId &&
        d.unit === program.plan.unit,
    );
    const target = decisions[0]?.target;
    if (
      decisions.length !== 1 ||
      (!pro && !basicStrategy(decisions[0]?.strategy)) ||
      !target ||
      target.ruleVersion !== currentRule ||
      !Number.isFinite(target.weight) ||
      target.weight <= 0
    )
      return [];
    const sets = item.sets.filter((s) => s.kind === "work");
    if (
      !sets.length ||
      sets.length !== target.reps.length ||
      !sets.every((s, i) => {
        const reps = target.reps[i]!;
        return Number.isInteger(reps) && reps >= s.repsMin && reps <= s.repsMax;
      })
    )
      return [];
    return [target];
  });
}

export function selectedTargets(
  program: ProgramView,
  saved: SavedTargets | undefined,
  ids: string[] | null | undefined,
) {
  if (!ids?.length) return [];
  // Replay already selected IDs exactly. Server revalidation resolves loss of
  // rights as a conflict without rewriting any recorded workout.
  const chosen = forNext(program, saved, true).filter((target) =>
    ids.includes(target.cardId),
  );
  return chosen.length === ids.length ? chosen : null;
}

export function draftValues(plan: PlanSnapshot, targets: AppliedTarget[]) {
  return plan.day.items.map((item) => {
    const selected = targets.find((a) => a.itemId === item.id);
    let i = 0;
    return item.sets.map((goal) =>
      selected && goal.kind === "work"
        ? { id: goal.id, weight: selected.weight, reps: selected.reps[i++]! }
        : { id: goal.id, weight: goal.weight, reps: goal.repsMin },
    );
  });
}
export function proposalLabel(card: EngineCard | null, locale: "ru" | "en") {
  const weight = card?.result.proposedWeight;
  if (!card || weight == null || !canAccept(card, weight)) return null;
  return appliedLabel(
    {
      cardId: card.id,
      itemId: card.itemId,
      ruleVersion: card.result.ruleVersion,
      weight,
      reps: card.result.proposedReps,
    },
    locale,
    card.unit,
  );
}

export function appliedLabel(
  target: AppliedTarget,
  locale: "ru" | "en",
  unit: string,
) {
  const mass =
    target.weight.toLocaleString(locale) +
    " " +
    (locale === "ru" && unit === "kg" ? "кг" : unit);
  return target.reps.length > 1 &&
    target.reps.every((reps) => reps === target.reps[0])
    ? target.reps.length + " × (" + mass + " × " + target.reps[0] + ")"
    : mass + " × " + target.reps.join(" / ");
}
