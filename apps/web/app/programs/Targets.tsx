import type { PlanItem, WorkoutSession } from "@enix/api-client";
import {
  programText,
  adjustmentText,
  scheduleText,
  workoutText,
  type Locale,
} from "@enix/i18n";
import { targetLabel } from "./model";
import { appliedLabel } from "../engine/adjustments";

type Props = { session: WorkoutSession; locale: Locale };
function goalLines(item: PlanItem, unit: string, locale: Locale) {
  const lines: { label: string; count: number }[] = [];
  const text = workoutText[locale];
  for (const goal of item.sets) {
    const label =
      (goal.kind === "warmup" ? text.warmup + " · " : "") +
      targetLabel(goal, unit, locale);
    const last = lines.at(-1);
    if (last?.label === label) last.count++;
    else lines.push({ label, count: 1 });
  }
  return lines
    .map(
      (line) =>
        (line.count > 1 ? line.count + " × (" : "") +
        line.label +
        (line.count > 1 ? ")" : ""),
    )
    .join(" / ");
}
export function PlanStamp({ session, locale }: Props) {
  const { plan, unit } = session;
  if (!plan) return null;
  const t = programText[locale];
  const schedule = scheduleText[locale];
  const names = plan.exercises;
  return (
    <div className="plan-stamp" data-plan-version={plan.reference.version}>
      <strong>
        {plan.programName} · v{plan.reference.version}
      </strong>
      <small>
        {plan.blockName} · {t.week} {plan.week}
        {plan.deload ? " · " + t.deload : ""}
      </small>
      <details>
        <summary>
          {t.original} · {plan.day.name}
        </summary>
        <ul>
          {plan.day.items.map((item) => {
            const applied = plan.adjustments?.find(
              (row) => row.itemId === item.id,
            );
            const name =
              names?.find((e) => e.exerciseId === item.exerciseId)?.[locale] ??
              session.snapshots.find((s) => s.exerciseId === item.exerciseId)?.[
                locale
              ];
            const alternative = names?.find(
              (e) => e.exerciseId === item.alternativeId,
            )?.[locale];
            const strategy =
              schedule.strategy[
                item.strategy as keyof typeof schedule.strategy
              ];
            return (
              <li key={item.id}>
                <b>{name}</b>
                <span>{goalLines(item, unit, locale)}</span>
                {applied && (
                  <span data-applied-goal>
                    {adjustmentText[locale].applied} ·{" "}
                    {appliedLabel(applied, locale, unit)} ·{" "}
                    {applied.ruleVersion}
                  </span>
                )}
                <small>
                  {strategy} · {workoutText[locale].rest} {item.restSeconds}{" "}
                  {workoutText[locale].seconds}
                </small>
                {alternative && (
                  <span>
                    {t.option} · {alternative}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
export function Targets({
  session,
  locale,
  item,
  replace,
  blocked,
}: Props & { item: PlanItem; replace?: () => void; blocked: boolean }) {
  const t = programText[locale];
  const applied = session.plan?.adjustments?.find(
    (row) => row.itemId === item.id,
  );
  const change = adjustmentText[locale];
  const alternate = session.plan?.exercises?.find(
    (e) => e.exerciseId === item.alternativeId,
  )?.[locale];
  return (
    <div className="plan-targets" data-targets>
      {applied && (
        <p data-applied-goal>
          <strong>{change.applied}</strong>
          {appliedLabel(applied, locale, session.unit)}
        </p>
      )}
      <p>
        <strong>{applied ? change.initial : t.target}</strong>
        {goalLines(item, session.unit, locale)}
      </p>
      <p>
        {t.rest} · {item.restSeconds} {workoutText[locale].seconds}
      </p>
      {alternate && replace && (
        <button
          type="button"
          disabled={blocked}
          data-plan-alternative
          onClick={replace}
        >
          {t.chooseAlternative} · {alternate}
        </button>
      )}
    </div>
  );
}
