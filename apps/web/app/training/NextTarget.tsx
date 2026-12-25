import type { Library, ProgramView, WorkoutSession } from "@enix/api-client";
import {
  adjustmentText,
  engineText,
  scheduleText,
  summaryText,
} from "@enix/i18n";
import { Button, Notice } from "@enix/ui";
import { ArrowRight } from "lucide-react";
import { homeTarget } from "../account/homeTarget";
import type { AccountState } from "../account/session";
import { useProgramBook } from "../programs/useProgramBook";
import { planSnapshot } from "../programs/schedule";
import { useProgression } from "../engine/useProgression";
import { proposalLabel } from "../engine/adjustments";
import {
  currentForItem,
  engineCommand,
  parseRule,
  ruleForm,
  verifiedCount,
} from "../engine/engineModel";
import { mass } from "../engine/EngineResult";

type Props = {
  state: AccountState;
  session: WorkoutSession;
  history: WorkoutSession[];
  close: () => void;
};

export function NextTarget(props: Props) {
  const { state, session, close } = props;
  const { locale } = state.profile!;
  const t = summaryText[locale];
  const { book, library, query } = useProgramBook(state);
  const reference = session.plan!.reference;
  const program = book?.programs.find((p) => p.id === reference.programId);
  const refresh = () =>
    state.storage.device ? state.storage.device.sync() : void query.refetch();
  if (query.isFetching)
    return (
      <p className="summary-note" role="status">
        {t.loading}
      </p>
    );
  if (query.error || !book || !library)
    return (
      <Notice kind="error">
        {t.missing}
        <Button variant="outline" onClick={refresh}>
          {t.reload}
        </Button>
      </Notice>
    );
  if (!program)
    return (
      <p className="summary-note" data-summary-missing>
        {t.changed}
        <a className="btn outlined" href="#plans" onClick={close}>
          {t.programs}
        </a>
      </p>
    );
  const slot = program.next;
  // A local operation receipt can arrive before the full schedule refresh.
  // Never reuse the finished day or an already completed slot as the next one.
  if (
    slot &&
    (slot.status !== "pending" ||
      props.history.some((s) => s.plan?.reference.slotId === slot.id))
  ) {
    return (
      <Notice kind="offline">
        {t.pending}
        <Button variant="outline" onClick={refresh}>
          {t.reload}
        </Button>
      </Notice>
    );
  }
  if (!slot)
    return (
      <section className="summary-next" data-summary-end>
        <p>{t.end}</p>
        <a className="btn primary" href="#plans" onClick={close}>
          {t.programs}
          <ArrowRight size={17} />
        </a>
      </section>
    );
  return (
    <DayTarget
      key={program.id + "/" + program.version + "/" + slot.id}
      {...props}
      program={program}
      library={library}
    />
  );
}

function DayTarget({
  state,
  session,
  program,
  library,
  history,
  close,
}: Props & { program: ProgramView; library: Library }) {
  const { locale, entitlements } = state.profile!;
  const t = summaryText[locale],
    a = adjustmentText[locale],
    engine = engineText[locale];
  const advice = useProgression(state, program, true, false);
  const slot = program.next!;
  const details = "#plans/" + program.id;
  const target = homeTarget(program, library, advice.accepted, history, locale);
  if (!target)
    return (
      <p className="summary-note">
        {t.changed}
        <a className="btn outlined" href={details} onClick={close}>
          {t.current}
        </a>
      </p>
    );
  const plan = planSnapshot(program, slot);
  const item = plan.day.items[0]!;
  const book = advice.panel.book;
  const card = currentForItem(
    book,
    plan.reference,
    item,
    program.plan.unit,
    !!entitlements?.pro,
  );
  const count = card && verifiedCount(card);
  const base = book?.cards.some(
    (row) =>
      row.sessionId === session.id &&
      row.reference.programId === program.id &&
      !row.restricted &&
      row.decision === "applied" &&
      row.baseline?.status === "available" &&
      row.baseline.programVersion === program.version,
  );
  const proposal = proposalLabel(card, locale);
  const strategy = item.strategy;
  const eligible =
    book?.mode === "adaptive" &&
    (strategy === "linear" || strategy === "double") &&
    !plan.deload &&
    !slot.coachDay &&
    !target.original;
  const needsGym = eligible && !library.gyms.length && !card;
  const gym = library.gyms.length === 1 ? library.gyms[0] : null;
  // A quick evaluation is always a deliberate click, only for the visible
  // day and an unambiguous gym. Never replace or reopen an existing decision.
  const priorDecision = book?.cards.some(
    (c) => c.reference.slotId === slot.id && c.itemId === item.id,
  );
  const options =
    eligible && !priorDecision && gym && !base
      ? parseRule(ruleForm(item, program.plan.unit, locale, gym.id)).options
      : null;
  const canCalculate = !!(book && options && gym && !advice.warning);
  const jump = card || eligible || target.original;
  const url = needsGym
    ? "#library/gym/" + program.id
    : jump
      ? details + "/engine"
      : details;
  const date =
    slot.date &&
    new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(slot.date + "T00:00:00Z"));
  const strategyNames = scheduleText[locale].strategy;
  return (
    <section data-summary-next className="summary-next">
      <p className="kicker">
        {t.next}
        {date && " · " + date}
      </p>
      <h3>{plan.day.name}</h3>
      <p>
        {target.name}
        {target.load && " · " + target.load}
      </p>
      <div className="summary-next-goal">
        <span>{target.original ? a.accepted : t.plan}</span>
        <strong>{target.goal}</strong>
      </div>
      {target.original && (
        <p className="summary-note">
          {t.plan} · {target.original}
        </p>
      )}
      {base && (
        <div className="summary-base">
          <p className="summary-note">{t.baseHint}</p>
          <a
            className="btn outlined"
            href={details}
            data-summary-base
            onClick={close}
          >
            {t.baseline}
          </a>
        </div>
      )}
      {advice.waiting && (
        <p className="summary-note" role="status">
          {t.loading}
        </p>
      )}
      {advice.warning && (
        <Notice kind="error">
          {advice.warning}
          {advice.retry && (
            <Button
              variant="outline"
              disabled={advice.waiting}
              onClick={() => advice.panel.onCommand(advice.retry!)}
            >
              {a.retry}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={advice.waiting}
            onClick={advice.refresh}
          >
            {a.refresh}
          </Button>
        </Notice>
      )}
      {count && (
        <p className="summary-note" data-summary-comparable={count}>
          {count === 1 ? engine.oneMatch : engine.twoMatches}
        </p>
      )}
      {proposal && (
        <div
          className="summary-next-goal"
          data-summary-proposal
          aria-live="polite"
        >
          <span>{t.proposal}</span>
          <strong>{proposal}</strong>
        </div>
      )}
      {canCalculate && gym && book && options && (
        <>
          <p className="summary-note">
            {gym.name} · {strategyNames[strategy as keyof typeof strategyNames]}{" "}
            · {t.step} {mass(options.maxStep, program.plan.unit, locale)}
          </p>
          <Button
            data-summary-calculate
            disabled={advice.waiting}
            onClick={() =>
              advice.panel.onCommand(
                engineCommand(book, {
                  action: "evaluate",
                  reference: plan.reference,
                  itemId: item.id,
                  options,
                  gymId: gym.id,
                }),
              )
            }
          >
            {t.calculate}
            <ArrowRight size={18} />
          </Button>
        </>
      )}
      <a
        data-summary-plan
        href={url}
        onClick={close}
        className={"btn " + (canCalculate ? "quiet" : "primary")}
      >
        {needsGym
          ? engine.gymSetup
          : canCalculate
            ? t.configure
            : jump
              ? t.offered
              : t.current}{" "}
        <ArrowRight size={17} />
      </a>
    </section>
  );
}
