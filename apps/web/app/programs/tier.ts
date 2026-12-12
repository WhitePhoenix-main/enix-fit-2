import type { ProgramPlan } from "@enix/api-client";
import type { Draft } from "./builderModel";

export function basicStrategy(strategy: string | undefined) {
  return (
    strategy === "manual" || strategy === "linear" || strategy === "double"
  );
}

// Fixed plans may repeat uniform weeks. Only load changes, deloads, extra
// blocks or a restricted strategy require Pro at publication.
export function needsPro(plan: ProgramPlan | Draft) {
  return (
    plan.blocks.length > 1 ||
    plan.blocks.some(
      (block) =>
        block.weeks.some(
          (week) => week.deload || Number(week.weightDeltaPct) !== 0,
        ) ||
        block.days.some((day) =>
          day.items.some((item) => !basicStrategy(item.strategy)),
        ),
    )
  );
}
