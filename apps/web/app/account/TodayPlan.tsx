import { ArrowRight, ArrowUpRight, CalendarDays, Play } from "lucide-react";
import type {
  Library,
  ProgramBook,
  ProgramView,
  WorkoutCommand,
  WorkoutSession,
} from "@enix/api-client";
import { adjustmentText, homeText, scheduleText } from "@enix/i18n";
import { Button, Notice, Panel } from "@enix/ui";
import { useProgression } from "../engine/useProgression";
import { plannedStart } from "../programs/model";
import { PrimaryProgram } from "../programs/PrimaryProgram";
import { planSnapshot, todayInZone } from "../programs/schedule";
import { homeTarget } from "./homeTarget";
import type { AccountState } from "./session";

type Props = {
  state: AccountState;
  program: ProgramView;
  library: Library;
  book: ProgramBook;
  history: WorkoutSession[];
  now: Date;
  blocked: boolean;
  start: (command: WorkoutCommand) => Promise<void>;
};
export function TodayPlan({
  state,
  program,
  library,
  book,
  history,
  now,
  blocked,
  start,
}: Props) {
  const { locale } = state.profile!;
  const { local } = state.storage;
  const offline =
    state.offline ||
    state.localOnly ||
    !!local?.data.queue.length ||
    !!local?.issue;
  const t = homeText[locale],
    adjustment = adjustmentText[locale],
    schedule = scheduleText[locale];
  const advice = useProgression(state, program, true, offline);
  const accepted = advice.accepted;
  const locked = blocked || advice.waiting || advice.stalePlan;
  const target = homeTarget(program, library, accepted, history, locale);
  const slot = program.next!;
  const plan = planSnapshot(program, slot);
  const future =
    !!slot.date && slot.date > todayInZone(program.plan.timeZone, now);
  const startDay =
    slot.date &&
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(new Date(slot.date + "T00:00:00Z"));
  const url = "#plans/" + program.id;
  function launch(original = false) {
    if (!locked)
      void start(
        plannedStart(state.profile!, program, original ? [] : accepted),
      );
  }
  return (
    <>
      <section
        className="account-hero today-cover"
        data-home-next={future ? "rest" : slot.date ? "today" : "floating"}
      >
        <p className="kicker">
          {future ? t.rest : slot.date ? t.today : t.next}
          {plan.deload && " · " + schedule.deload}
        </p>
        <h2 data-long={plan.day.name.length > 32 || undefined}>
          {plan.day.name}
        </h2>
        <div className="today-meta">
          {startDay && (
            <span>
              <CalendarDays size={16} />
              {startDay}
            </span>
          )}
          <span>
            {plan.programName} · {schedule.week} {plan.week}
          </span>
        </div>
        <Button
          data-home-start="plan"
          disabled={locked || !target}
          onClick={() => launch()}
        >
          {advice.waiting
            ? adjustment.syncing
            : future
              ? t.early
              : accepted.length
                ? adjustment.apply
                : advice.warning
                  ? adjustment.original
                  : t.start}
          <Play size={16} fill="currentColor" />
        </Button>
      </section>
      <Panel className="today-focus">
        <div className="today-row">
          <span>{t.first}</span>
          <a
            className="today-link"
            href={url}
            data-home-plan
            aria-label={t.open}
            title={t.open}
          >
            <ArrowUpRight size={19} />
          </a>
        </div>
        {target ? (
          <>
            <h2>{target.name}</h2>
            <dl>
              <div className="focus-goal">
                <dt>{target.original ? t.once : t.plan}</dt>
                <dd data-home-target>{target.goal}</dd>
              </div>
              {target.original && (
                <div>
                  <dt>{t.plan}</dt>
                  <dd data-home-original>{target.original}</dd>
                </div>
              )}
              <div>
                <dt>{t.previous}</dt>
                <dd data-home-previous>{target.previous ?? "—"}</dd>
              </div>
            </dl>
            {target.load && <p>{target.load}</p>}
            {accepted.length > 0 && !target.original && (
              <p>
                {adjustment.accepted} · {accepted.length}
              </p>
            )}
          </>
        ) : (
          <Notice kind="error">{adjustment.stale}</Notice>
        )}
        {offline && state.storage.device && <p>{t.cached}</p>}
        {advice.warning && !offline && (
          <Notice kind="error">
            {advice.warning}
            <Button variant="outline" onClick={advice.refresh}>
              {adjustment.refresh}
            </Button>
          </Notice>
        )}
        <div className="focus-links">
          {accepted.length ? (
            <Button
              data-home-original-start
              variant="quiet"
              disabled={locked}
              onClick={() => launch(true)}
            >
              {adjustment.original}
              <ArrowRight size={16} />
            </Button>
          ) : (
            <a href={url}>
              {t.open}
              <ArrowRight size={16} />
            </a>
          )}
          <PrimaryProgram state={state} book={book} compact />
        </div>
      </Panel>
    </>
  );
}
