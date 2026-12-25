"use client";

import { useEffect, useId, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CalendarDays,
  CalendarClock,
  CalendarCheck2,
  CheckCircle2,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  CirclePlay,
  Copy,
  Pencil,
  Play,
  Repeat2,
  Share2,
  SlidersHorizontal,
  SkipForward,
  Timer,
  TrendingDown,
} from "lucide-react";
import type {
  AppliedTarget,
  Library,
  PlanSlot,
  PlanSnapshot,
  Profile,
  ProgramView,
} from "@enix/api-client";
import {
  libraryText,
  scheduleText,
  programText,
  adjustmentText,
  type Locale,
} from "@enix/i18n";
import { Button, Field, Panel, Sheet, Notice } from "@enix/ui";
import { EnginePanel } from "../engine/EnginePanel";
import { WorkingWeight } from "../engine/WorkingWeight";
import { useProgression } from "../engine/useProgression";
import { appliedLabel } from "../engine/adjustments";
import type { AccountState } from "../account/session";
import {
  daysInWeek,
  hasCoachEdits,
  maxMoveDate,
  minMoveDate,
  moveDateIssue,
  planSnapshot,
  slotActions,
  todayInZone,
} from "./schedule";
import "./schedule.css";

type Props = {
  state: AccountState;
  profile: Profile;
  library: Library;
  program: ProgramView;
  busy: boolean;
  offline: boolean;
  active: boolean;
  onBack: () => void;
  onEdit: () => void;
  onOptimize: () => void;
  onCopy: () => void;
  onMove: (slotId: string, date: string) => void;
  onSkip: (slotId: string) => void;
  onStart: (targets: AppliedTarget[]) => void;
};

function formatDate(date: string, locale: Locale, short = false) {
  // Schedule dates are already civil dates in the program's time zone.
  return new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-US", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(!short && { weekday: "short", year: "numeric" }),
  }).format(new Date(date + "T00:00:00Z"));
}

function delta(percent: number) {
  return (percent > 0 ? "+" : percent < 0 ? "−" : "") + Math.abs(percent) + "%";
}

type Selection = { slot: PlanSlot; snapshot: PlanSnapshot; today: string };
type Change = "move" | "skip";
function ConfirmChange({
  program,
  slot,
  snapshot,
  profile,
  busy,
  offline,
  onMove,
  onSkip,
  today,
  change,
  close,
}: Pick<
  Props,
  "program" | "profile" | "busy" | "offline" | "onMove" | "onSkip"
> &
  Selection & { change: Change; close: () => void }) {
  const { locale, theme } = profile;
  const t = scheduleText[locale];
  const moving = change === "move";
  const [date, setDate] = useState(slot.date ?? "");
  const [attempted, attempt] = useState(false);
  const invalid = useId();
  const allowed = slotActions(program, slot, today)[change];
  const minimum = minMoveDate(program, today);
  const issue = !allowed
    ? "unavailable"
    : moving && attempted
      ? moveDateIssue(program, slot, date, today)
      : null;
  return (
    <Sheet
      title={moving ? t.moveTitle : t.skipTitle}
      locale={locale}
      theme={theme}
      label={libraryText[locale].close}
      onClose={close}
    >
      <form
        className="schedule-change"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || offline || !allowed) return;
          if (moving && moveDateIssue(program, slot, date, today)) {
            attempt(true);
            event.currentTarget.querySelector("input")?.focus();
            return;
          }
          close();
          if (moving) onMove(slot.id, date);
          else onSkip(slot.id);
        }}
      >
        <strong>{snapshot.day.name}</strong>
        <p>
          {snapshot.blockName} · {t.week} {slot.week}
          {slot.date && " · " + formatDate(slot.date, locale)}
        </p>
        <p>{moving ? t.moveInfo : t.skipInfo}</p>
        {moving && (
          <Field
            type="date"
            name="date"
            label={t.newDate + " · " + program.plan.timeZone}
            required
            min={minimum}
            max={maxMoveDate}
            value={date}
            aria-invalid={!!issue}
            aria-describedby={issue ? invalid : undefined}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
        {issue && (
          <p id={invalid} role="alert">
            {t.errors[issue]}
            {issue === "tooEarly" && " · " + formatDate(minimum, locale)}
          </p>
        )}
        <Button
          type="submit"
          data-confirm-move={moving || undefined}
          data-confirm-skip={!moving || undefined}
          disabled={busy || offline || !allowed}
        >
          {moving ? t.confirmMove : t.confirmSkip}
        </Button>
        <Button variant="quiet" onClick={close}>
          {t.cancel}
        </Button>
      </form>
    </Sheet>
  );
}

function Targets({
  snapshot,
  library,
  locale,
  unit,
}: {
  snapshot: PlanSnapshot;
  library: Library;
  locale: Locale;
  unit: string;
}) {
  const t = scheduleText[locale],
    lib = libraryText[locale];
  const number = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 3,
    useGrouping: false,
  });
  const exercises = new Map(
    library.exercises.map((exercise) => [exercise.id, exercise]),
  );
  return (
    <Panel className="schedule-targets">
      <h2>{t.targets}</h2>
      {snapshot.day.items.map((item, index) => {
        const exercise = exercises.get(item.exerciseId);
        const alternate =
          item.alternativeId && exercises.get(item.alternativeId);
        return (
          <section key={item.id} className="schedule-item">
            <div className="schedule-exercise">
              <span>{String(index + 1).padStart(2, "0")}</span>
              <h3>{exercise?.[locale].name ?? t.unknown}</h3>
            </div>
            <p className="schedule-kind">
              {exercise && (
                <span>
                  {lib.loads[exercise.load as keyof typeof lib.loads]}
                </span>
              )}
              {item.group > 0 && (
                <b>
                  {t.group} {item.group}
                </b>
              )}
              <span>
                <Timer size={15} aria-hidden />
                {t.rest} {item.restSeconds} {t.seconds}
              </span>
            </p>
            <p>
              {t.progression} ·{" "}
              {t.strategy[item.strategy as keyof typeof t.strategy] ??
                item.strategy}
            </p>
            <ol>
              {item.sets.map((goal, i) => {
                const reps =
                  goal.repsMin === goal.repsMax
                    ? String(goal.repsMin)
                    : goal.repsMin + "–" + goal.repsMax;
                return (
                  <li key={goal.id} data-goal={goal.id}>
                    <span>
                      {i + 1} · {goal.kind === "warmup" ? t.warmup : t.work}
                    </span>
                    <strong>
                      {goal.weight !== null &&
                        number.format(goal.weight) +
                          " " +
                          (unit === "lb" ? t.lb : t.kg) +
                          " × "}
                      {reps} {t.reps}
                    </strong>
                    {(goal.rir !== null || goal.rpe !== null) && (
                      <small>
                        {[
                          goal.rir !== null && "RIR " + number.format(goal.rir),
                          goal.rpe !== null && "RPE " + number.format(goal.rpe),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </li>
                );
              })}
            </ol>
            {item.alternativeId && (
              <p className="schedule-alternative">
                <ArrowRightLeft size={16} aria-hidden />
                {t.alternate} · {alternate ? alternate[locale].name : t.unknown}
              </p>
            )}
          </section>
        );
      })}
    </Panel>
  );
}

const icons = {
  pending: CircleDashed,
  started: CirclePlay,
  done: CheckCircle2,
  skipped: SkipForward,
};
function Schedule({
  program,
  slot,
  locale,
  select,
}: {
  program: ProgramView;
  slot: PlanSlot;
  locale: Locale;
  select: (id: string) => void;
}) {
  const t = scheduleText[locale],
    lib = libraryText[locale];
  const { plan, slots, next } = program;
  const block = plan.blocks.find((b) => b.id === slot.blockId)!;
  const completed = slots.filter((s) => s.status === "done").length;
  const weekDays = daysInWeek(program, block.id, slot.week);
  function changeWeek(week: number, blockId = block.id) {
    const days = daysInWeek(program, blockId, week);
    const choice =
      days.find((s) => s.dayId === slot.dayId) ??
      days.find((s) => s.id === next?.id) ??
      days[0];
    if (choice) select(choice.id);
  }
  return (
    <Panel className="schedule-picker">
      <div className="schedule-count">
        <h2>{t.schedule}</h2>
        <span>
          {t.completed} {completed} / {slots.length}
        </span>
      </div>
      <progress aria-label={t.completed} max={slots.length} value={completed} />
      <label className="field">
        {t.block}
        <select
          value={block.id}
          data-block-id
          onChange={(event) => changeWeek(1, event.target.value)}
        >
          {plan.blocks.map((b, i) => (
            <option key={b.id} value={b.id}>
              {i + 1}. {b.name}
            </option>
          ))}
        </select>
      </label>
      <div className="schedule-week">
        <Button
          variant="outline"
          aria-label={t.previous}
          disabled={slot.week === 1}
          onClick={() => changeWeek(slot.week - 1)}
        >
          <ChevronLeft size={19} aria-hidden />
        </Button>
        <select
          aria-label={t.week}
          data-week-index
          value={slot.week}
          onChange={(event) => changeWeek(Number(event.target.value))}
        >
          {block.weeks.map((week, i) => (
            <option key={i} value={i + 1}>
              {t.week} {i + 1}
              {week.weightDeltaPct ? " · " + delta(week.weightDeltaPct) : ""}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          aria-label={t.following}
          disabled={slot.week === block.weeks.length}
          onClick={() => changeWeek(slot.week + 1)}
        >
          <ChevronRight size={19} aria-hidden />
        </Button>
      </div>
      <div className="schedule-days">
        {weekDays.map((candidate, index) => {
          const status = candidate.status;
          const Icon = icons[status];
          const changed = candidate.date !== candidate.originalDate;
          const upcoming = candidate.id === next?.id && status === "pending";
          const name = block.days.find((d) => d.id === candidate.dayId)?.name;
          return (
            <button
              key={candidate.id}
              type="button"
              data-slot={candidate.id}
              data-ordinal={candidate.ordinal}
              data-status={status}
              aria-pressed={candidate.id === slot.id}
              onClick={() => select(candidate.id)}
            >
              <span>
                <Icon size={16} aria-hidden />
                {upcoming ? t.upcoming : t.status[status]}
              </span>
              <b>{name}</b>
              <small>
                {candidate.date
                  ? formatDate(candidate.date, locale, true)
                  : t.day + " " + (index + 1)}
                {changed && " · " + t.moved}
              </small>
            </button>
          );
        })}
      </div>
      {block.priorities.length > 0 && (
        <p>
          {t.priority} ·{" "}
          {block.priorities
            .map((key) => lib.muscles[key as keyof typeof lib.muscles] ?? key)
            .join(", ")}
        </p>
      )}
    </Panel>
  );
}

export function PlanDetail(props: Props) {
  const {
    program,
    profile,
    library,
    busy: locked,
    offline,
    active,
    onBack,
    onCopy,
    onEdit,
    onStart,
  } = props;
  const { locale } = profile;
  const t = scheduleText[locale];
  const { plan, next, slots } = program;
  const inProgress = active || next?.status === "started";
  const advice = useProgression(
    props.state,
    program,
    !!next && !inProgress,
    offline,
  );
  const a = adjustmentText[locale];
  const busy = locked || advice.saving || advice.stalePlan;
  const changes = advice.accepted;
  const fixed = plan.mode === "fixed";
  const Mode = fixed ? CalendarDays : Repeat2;
  const [selection, select] = useState<string>();
  const [confirm, ask] = useState<{
    change: Change;
    revision: number;
    slotId: string;
  } | null>(null);
  const [today, setToday] = useState(() => todayInZone(plan.timeZone));
  useEffect(() => {
    function update() {
      setToday(todayInZone(plan.timeZone));
    }
    update();
    const timer = setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [plan.timeZone]);
  const slot = slots.find((s) => s.id === selection) ?? next ?? slots.at(-1);
  const disabled = busy || offline;
  const snapshot = slot && planSnapshot(program, slot);
  const actions = slot && slotActions(program, slot, today);
  const moved = slot?.date !== slot?.originalDate;
  const setup =
    !advice.visible &&
    advice.panel.book?.mode === "manual" &&
    snapshot?.day.items.some((item) => item.strategy !== "manual") &&
    !snapshot.deload;
  return (
    <div data-plan-detail className="schedule-detail">
      <div className="schedule-toolbar">
        <Button variant="quiet" data-plan-back onClick={onBack}>
          <ArrowLeft size={18} aria-hidden />
          {t.back}
        </Button>
        <Button
          variant="outline"
          data-edit-plan
          onClick={onEdit}
          disabled={disabled}
        >
          <Pencil size={16} aria-hidden />
          {t.edit}
        </Button>
        <Button
          variant="outline"
          data-copy-plan
          onClick={onCopy}
          disabled={disabled}
        >
          <Copy size={16} aria-hidden />
          {t.copy}
        </Button>
        <Button
          data-share-plan
          disabled={disabled}
          variant="outline"
          onClick={() => {
            location.hash = "friends/new/" + program.id;
          }}
        >
          <Share2 size={16} aria-hidden />
          {t.share}
        </Button>
      </div>
      <header className="schedule-title plan-heading">
        <div>
          <h1 tabIndex={-1}>{plan.name}</h1>
          <p>
            <Mode size={16} aria-hidden />
            {fixed ? t.fixed : t.floating} · {t.version} {program.version}
            {fixed && " · " + plan.timeZone}
          </p>
        </div>
        {profile.entitlements?.pro ? (
          <Button
            data-optimize-program
            variant="outline"
            disabled={disabled}
            onClick={props.onOptimize}
          >
            <SlidersHorizontal size={17} aria-hidden />
            {programText[locale].optimize}
          </Button>
        ) : (
          <a
            data-tier-optimize
            className="btn outlined program-tier"
            href="#subscription"
          >
            {programText[locale].optimize} · Pro
          </a>
        )}
      </header>
      {hasCoachEdits(program) && (
        <p data-coach-template className="schedule-exceptions">
          {t.baseOnly} {t.publishReset}
        </p>
      )}
      {slot && snapshot && actions ? (
        <div className="schedule-columns">
          <Schedule
            locale={locale}
            program={program}
            slot={slot}
            select={select}
          />
          <div className="schedule-content">
            <Panel className="schedule-preview" data-slot-detail={slot.id}>
              <div className="schedule-tags">
                <span className="kicker">
                  {actions.start ? t.next : t.status[slot.status]}
                </span>
                {slot.coachDay && <span data-coach-adjusted>{t.adjusted}</span>}
                {snapshot.deload && (
                  <span data-deload>
                    <TrendingDown size={16} aria-hidden />
                    {t.deload}
                  </span>
                )}
              </div>
              <h2 aria-live="polite">{snapshot.day.name}</h2>
              {slot.date && (
                <p>
                  <CalendarCheck2 size={16} aria-hidden />
                  {formatDate(slot.date, locale)}
                </p>
              )}
              {moved && slot.originalDate && (
                <p>
                  {t.original} · {formatDate(slot.originalDate, locale)}
                </p>
              )}
              <p>
                {snapshot.blockName} · {t.week} {snapshot.week} ·{" "}
                {snapshot.weightDeltaPct
                  ? t.weight + " " + delta(snapshot.weightDeltaPct)
                  : t.base}
              </p>
              {actions.start && !inProgress && changes.length > 0 && (
                <div data-accepted-targets className="once-summary">
                  <strong>{a.accepted}</strong>
                  {changes.map((change) => {
                    const item = snapshot.day.items.find(
                      (row) => row.id === change.itemId,
                    )!;
                    const exercise = library.exercises.find(
                      (ex) => ex.id === item.exerciseId,
                    );
                    return (
                      <p key={change.cardId}>
                        {exercise?.[locale].name}
                        <b>{appliedLabel(change, locale, plan.unit)}</b>
                      </p>
                    );
                  })}
                </div>
              )}
              <div className="schedule-actions">
                {inProgress ? (
                  <a className="btn primary" href="#workout" data-open-workout>
                    {t.openWorkout}
                    <ArrowRight size={18} aria-hidden />
                  </a>
                ) : actions.start ? (
                  <Button
                    data-start-plan
                    disabled={busy || advice.waiting}
                    onClick={() => onStart(changes)}
                  >
                    <Play size={16} fill="currentColor" aria-hidden />
                    {advice.waiting && !advice.saving
                      ? a.syncing
                      : changes.length
                        ? a.apply
                        : advice.warning
                          ? a.original
                          : t.start}
                  </Button>
                ) : next ? (
                  <Button
                    variant="outline"
                    data-next-plan
                    onClick={() => select(next.id)}
                  >
                    {t.showNext}
                    <ArrowRight size={18} aria-hidden />
                  </Button>
                ) : (
                  <strong>{t.end}</strong>
                )}
                {(actions.move || actions.skip) && (
                  <div>
                    {actions.move && (
                      <Button
                        variant="outline"
                        data-move-slot
                        disabled={disabled}
                        onClick={() =>
                          ask({
                            change: "move",
                            slotId: slot.id,
                            revision: program.revision,
                          })
                        }
                      >
                        <CalendarClock size={17} aria-hidden />
                        {t.move}
                      </Button>
                    )}
                    {actions.skip && (
                      <Button
                        variant="quiet"
                        data-skip-slot
                        disabled={disabled}
                        onClick={() =>
                          ask({
                            change: "skip",
                            slotId: slot.id,
                            revision: program.revision,
                          })
                        }
                      >
                        <SkipForward size={16} aria-hidden />
                        {t.skip}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {actions.start && !inProgress && (
                <div className="once-actions">
                  {changes.length > 0 && (
                    <Button
                      variant="outline"
                      disabled={busy || advice.waiting}
                      data-start-original
                      onClick={() => onStart([])}
                    >
                      {a.original}
                    </Button>
                  )}
                  {setup && (
                    <small data-adaptive-hint>
                      {programText[locale].manualHint}
                    </small>
                  )}
                  {!offline ? (
                    <Button
                      variant="quiet"
                      data-open-engine
                      aria-expanded={advice.visible}
                      onClick={() => advice.toggle(!advice.visible)}
                    >
                      <ChartNoAxesCombined size={18} />
                      {advice.visible
                        ? a.close
                        : setup
                          ? programText[locale].engineSetup
                          : a.open}
                    </Button>
                  ) : (
                    <small>{a.online}</small>
                  )}
                </div>
              )}
            </Panel>
            {actions.start && !inProgress && !offline && (
              <>
                <WorkingWeight
                  profile={profile}
                  program={program}
                  book={advice.panel.book}
                  busy={locked || advice.panel.busy}
                  onCommand={advice.panel.onCommand}
                />
                {advice.warning && (!advice.visible || advice.retry) && (
                  <Notice kind="error">
                    <span data-tier-denied={advice.tierDenied ? "" : undefined}>
                      {advice.warning}
                    </span>
                    {advice.retry && (
                      <Button
                        disabled={busy}
                        data-retry-decision
                        onClick={() => advice.panel.onCommand(advice.retry!)}
                      >
                        {a.retry}
                      </Button>
                    )}
                    {advice.needsRefresh && (
                      <Button
                        variant="outline"
                        disabled={locked || advice.saving}
                        onClick={advice.refresh}
                      >
                        {a.refresh}
                      </Button>
                    )}
                  </Notice>
                )}
                {advice.visible && (
                  <EnginePanel
                    key={slot.id}
                    program={program}
                    profile={profile}
                    library={library}
                    {...advice.panel}
                    busy={locked || advice.panel.busy}
                  />
                )}
              </>
            )}
            <Targets
              snapshot={snapshot}
              library={library}
              locale={locale}
              unit={plan.unit}
            />
          </div>
          {confirm &&
            confirm.slotId === slot.id &&
            confirm.revision === program.revision && (
              <ConfirmChange
                {...props}
                slot={slot}
                snapshot={snapshot}
                today={today}
                change={confirm.change}
                close={() => ask(null)}
              />
            )}
        </div>
      ) : (
        <Panel>{t.end}</Panel>
      )}
    </div>
  );
}
