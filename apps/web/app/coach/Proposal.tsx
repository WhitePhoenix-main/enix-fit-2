import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type {
  CoachAssignment,
  CoachEdit,
  CoachProposal,
  CoachSlot,
  PlanGoal,
} from "@enix/api-client";
import { coachText, scheduleText, type Locale } from "@enix/i18n";
import { Button } from "@enix/ui";
import {
  goals,
  readEdit,
  selectedGoal,
  type Begin,
  type Draft,
  type Failure,
} from "./coachModel";
type Context = { assignment: CoachAssignment; locale: Locale };
type Row = ReturnType<typeof goals>[number];
function goalLabel({ assignment, locale }: Context, row: Row, compact = false) {
  const s = scheduleText[locale],
    t = coachText[locale];
  const movement =
    assignment.exercises.find((e) => e.exerciseId === row.item.exerciseId)?.[
      locale
    ] ?? s.unknown;
  if (compact)
    return (
      row.position + 1 + ". " + movement + " · " + t.set + " " + (row.index + 1)
    );
  return (
    row.position +
    1 +
    ". " +
    movement +
    " · " +
    t.set +
    " " +
    (row.index + 1) +
    " · " +
    s[row.goal.kind]
  );
}
function slotLabel(slot: CoachSlot, locale: Locale) {
  return coachText[locale].slot + " " + slot.ordinal + " · " + slot.day.name;
}
export function Upcoming({ slots, ...ctx }: Context & { slots: CoachSlot[] }) {
  const t = coachText[ctx.locale];
  const [selected, choose] = useState("");
  const slot = slots.find((v) => v.slotId === selected) ?? slots[0];
  if (!slot) return null;
  return (
    <details>
      <summary data-coach-upcoming>
        {t.upcoming} · {slots.length}
        <ChevronDown size={17} />
      </summary>
      <div className="cw-stack cw-form">
        <label className="field">
          {t.slot}
          <select
            data-coach-upcoming-slot
            value={slot.slotId}
            onChange={(event) => choose(event.target.value)}
          >
            {slots.map((v) => (
              <option key={v.slotId} value={v.slotId}>
                {slotLabel(v, ctx.locale)}
              </option>
            ))}
          </select>
        </label>
        <div className="cw-stack cw-inset">
          <strong>{slotLabel(slot, ctx.locale)}</strong>
          {goals(slot).map((row) => (
            <div key={row.goal.id} className="cw-notes">
              <span>{goalLabel(ctx, row)}</span>
              <strong>{target(ctx, row.goal)}</strong>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
function target(
  ctx: Context,
  goal: Pick<PlanGoal, "weight" | "repsMin" | "repsMax">,
) {
  const { assignment, locale } = ctx;
  const s = scheduleText[locale],
    t = coachText[locale];
  return (
    (goal.weight === null
      ? t.noWeight
      : goal.weight.toLocaleString(locale, { maximumFractionDigits: 3 }) +
        " " +
        s[assignment.plan.unit]) +
    " · " +
    goal.repsMin +
    (goal.repsMax !== goal.repsMin ? "–" + goal.repsMax : "") +
    " " +
    s.reps
  );
}
function Difference({
  previous,
  edit,
  stale,
  slot,
  ...ctx
}: Context & {
  previous: PlanGoal;
  edit: CoachEdit;
  stale?: boolean;
  slot?: CoachSlot;
}) {
  const t = coachText[ctx.locale];
  const row = goals(slot).find((r) => r.goal.id === edit.goalId);
  return (
    <div className="cw-stack cw-inset" data-coach-diff>
      {slot && row && (
        <div className="cw-notes">
          <strong>{slotLabel(slot, ctx.locale)}</strong>
          <p>{goalLabel(ctx, row)}</p>
        </div>
      )}
      <dl className="cw-diff">
        <div>
          <dt>{stale ? t.original : t.before}</dt>
          <dd>{target(ctx, previous)}</dd>
        </div>
        <div>
          <dt>{t.after}</dt>
          <dd>{target(ctx, edit)}</dd>
        </div>
      </dl>
      {stale && <p className="cw-sub">{t.outdated}</p>}
    </div>
  );
}
type ProposalProps = Context & {
  proposal: CoachProposal;
  slots: CoachSlot[];
  asCoach: boolean;
  begin?: Begin;
};
export function Proposal({
  proposal,
  slots,
  asCoach,
  begin,
  ...ctx
}: ProposalProps) {
  const { id, previous, edit } = proposal,
    t = coachText[ctx.locale];
  const slot = slots.find(
    (row) =>
      row.assignmentId === proposal.assignmentId && row.slotId === edit.slotId,
  );
  const stale =
    proposal.stale ||
    !slot ||
    slot.programRevision !== edit.programRevision ||
    !goals(slot).some((r) => r.goal.id === edit.goalId);
  return (
    <div
      className="cw-stack"
      data-coach-proposal={begin ? id : undefined}
      data-stale={String(stale)}
    >
      <strong>{t.proposal}</strong>
      <Difference {...ctx} {...{ previous, edit, slot, stale }} />
      {begin && (
        <div className="cw-actions">
          {asCoach ? (
            <Button
              variant="outline"
              data-coach-withdraw
              onClick={() => begin({ action: "withdraw", id })}
            >
              {t.actions.withdraw}
            </Button>
          ) : (
            <>
              <Button
                data-coach-approve
                disabled={stale}
                onClick={() => begin({ action: "approve", id })}
              >
                {t.actions.approve}
              </Button>
              <Button
                variant="outline"
                data-coach-reject
                onClick={() => begin({ action: "reject", id })}
              >
                {t.actions.reject}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type Editor = Context & {
  slots: CoachSlot[];
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  error: Failure | null;
  disabled: boolean;
};
export function Editor({
  slots,
  draft,
  update,
  error,
  disabled,
  ...ctx
}: Editor) {
  const { locale, assignment } = ctx,
    t = coachText[locale],
    s = scheduleText[locale];
  const choices = slots.filter((v) => v.assignmentId === assignment.id);
  const slot = choices.find((v) => v.slotId === draft.slotId);
  const rows = goals(slot);
  const current = rows.find((row) => row.goal.id === draft.goalId);
  const { edit } = readEdit(slot, draft);
  if (!slot || !current || slot.programRevision !== draft.revision)
    return <p role="alert">{t.outdated}</p>;
  return (
    <>
      <p>{t.single}</p>
      <label className="field">
        {t.slot}
        <select
          data-coach-slot
          value={slot.slotId}
          disabled={disabled}
          onChange={(event) =>
            update(
              selectedGoal(
                choices.find((v) => v.slotId === event.target.value),
              ),
            )
          }
        >
          {choices.map((v) => (
            <option key={v.slotId} value={v.slotId}>
              {slotLabel(v, locale)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t.set}
        <select
          data-coach-goal
          value={current.goal.id}
          disabled={disabled}
          onChange={(event) => update(selectedGoal(slot, event.target.value))}
        >
          {rows.map((row) => (
            <option key={row.goal.id} value={row.goal.id}>
              {goalLabel(ctx, row, true)}
            </option>
          ))}
        </select>
      </label>
      <div className="cw-numeric">
        {current.goal.weight !== null && (
          <label className="field">
            {t.weight} · {s[assignment.plan.unit]}
            <input
              data-coach-weight
              inputMode="decimal"
              value={draft.weight}
              onChange={(event) => update({ weight: event.target.value })}
              aria-invalid={error === "weight"}
              disabled={disabled}
            />
          </label>
        )}
        <label className="field">
          {t.min}
          <input
            data-coach-min
            inputMode="numeric"
            value={draft.min}
            onChange={(event) => update({ min: event.target.value })}
            aria-invalid={error === "reps"}
            disabled={disabled}
          />
        </label>
        <label className="field">
          {t.max}
          <input
            data-coach-max
            inputMode="numeric"
            value={draft.max}
            onChange={(event) => update({ max: event.target.value })}
            aria-invalid={error === "reps"}
            disabled={disabled}
          />
        </label>
      </div>
      {edit ? (
        <Difference {...ctx} {...{ edit, slot }} previous={current.goal} />
      ) : (
        <div className="cw-notes cw-inset">
          <strong>{slotLabel(slot, locale)}</strong>
          <p>{goalLabel(ctx, current)}</p>
          <p>
            {t.before} · {target(ctx, current.goal)}
          </p>
        </div>
      )}
    </>
  );
}
