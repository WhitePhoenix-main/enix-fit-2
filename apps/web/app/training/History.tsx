"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Pencil,
  Repeat2,
  Timer,
  X,
} from "lucide-react";
import type { WorkoutSession } from "@enix/api-client";
import {
  libraryText,
  programText,
  reportText,
  summaryText,
  workoutText,
  type Locale,
} from "@enix/i18n";
import { PlanStamp } from "../programs/Targets";
import { Button, Panel, Sheet } from "@enix/ui";
import {
  historyRows,
  localStart,
  monthGrid,
  setLabels,
  setResult,
  shiftMonth,
  type HistoryRow,
} from "./historyModel";
import "./history.css";

type Props = {
  history: WorkoutSession[];
  locale: Locale;
  theme: "dark" | "light";
  timeZone: string;
  busy: boolean;
  active: boolean;
  onRepeat: (session: WorkoutSession) => void;
  onEdit: (session: WorkoutSession) => void;
  onSummary: (id: string) => void;
};

const copy = {
  ru: {
    title: "История тренировок",
    limit: "До 50 последних завершённых тренировок",
    weekdays: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
    prev: "Предыдущий месяц",
    next: "Следующий месяц",
    all: "Все даты",
    count: "Тренировок",
    more: "Показать ещё",
    empty: "За этот месяц в истории нет тренировок.",
    workout: "Тренировка",
    exercise: "Упражнение",
    sets: "Подходы",
    done: "Выполнено",
    skipped: "Пропущено",
    skip: "Пропущен",
    duration: "Без пауз",
    repeat: "Повторить",
    edit: "Исправить",
    active: "Завершите текущую тренировку, чтобы повторить или исправить эту.",
    group: "Группа",
    superset: "Суперсет",
    giant: "Гигантский сет",
    noSets: "Нет подходов",
    noZone: "Часовой пояс старта недоступен. Дата и время указаны по UTC.",
  },
  en: {
    title: "Workout history",
    limit: "Up to 50 recent completed workouts",
    weekdays: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
    prev: "Previous month",
    next: "Next month",
    all: "All dates",
    count: "Workouts",
    more: "Show more",
    empty: "No workouts in your history for this month.",
    workout: "Workout",
    exercise: "Exercise",
    sets: "Sets",
    done: "Completed",
    skipped: "Skipped",
    skip: "Skipped",
    duration: "Active time",
    repeat: "Repeat",
    edit: "Edit",
    active: "Finish your current workout to repeat or edit this one.",
    group: "Group",
    superset: "Superset",
    giant: "Giant set",
    noSets: "No sets",
    noZone:
      "The original time zone is unavailable. Date and time are shown in UTC.",
  },
};

function dates(locale: Locale) {
  const lang = locale === "ru" ? "ru-RU" : "en-US";
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { ...options, timeZone: "UTC" });
  const full = format({ dateStyle: "long" });
  const month = format({ month: "long", year: "numeric" });
  const short = format({ month: "short" });
  return {
    day: (key: string) => full.format(new Date(key)),
    month: (key: string) => month.format(new Date(key + "-01")),
    short: (key: string) => short.format(new Date(key)).replace(".", ""),
  };
}

export function SessionDetails({
  session,
  locale,
  highlight,
  view = "history",
}: {
  session: WorkoutSession;
  locale: Locale;
  highlight?: string;
  view?: "history" | "conflict";
}) {
  const t = copy[locale];
  const { entries, notes } = session.data;
  const loads: Record<string, string> = libraryText[locale].loads;
  const snapshots = new Map(session.snapshots.map((s) => [s.entryId, s]));
  const groups = new Map<number, number>();
  for (const e of entries)
    if (e.group > 0) groups.set(e.group, (groups.get(e.group) ?? 0) + 1);
  return (
    <>
      {session.data.recovery != null && (
        <p className="history-meta" data-history-recovery>
          {reportText[locale].recovery} · {session.data.recovery}/5 ·{" "}
          {reportText[locale].scale[session.data.recovery - 1]}
        </p>
      )}
      {notes && <p className="history-note">{notes}</p>}
      {entries.map((entry, index) => {
        const snap = snapshots.get(entry.id);
        const groupSize = groups.get(entry.group) ?? 0;
        const groupName =
          groupSize >= 3 ? t.giant : groupSize === 2 ? t.superset : t.group;
        return (
          <section className="history-entry" key={entry.id}>
            <h3>{snap?.[locale] || `${t.exercise} ${index + 1}`}</h3>
            <p className="history-meta">
              {[
                groupSize ? `${groupName} ${entry.group}` : null,
                snap && loads[snap.load],
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {entry.notes && <p className="history-note">{entry.notes}</p>}
            {!entry.sets.length && <p className="history-meta">{t.noSets}</p>}
            <ol>
              {entry.sets.map((set, i) => {
                const Icon = set.done ? Check : Minus;
                const draft = view === "conflict" && !set.done;
                const result = setResult(set, session.unit, locale, view);
                return (
                  <li
                    key={set.id}
                    className="history-set"
                    data-done={set.done}
                    data-conflict-draft={draft ? set.id : undefined}
                    data-source-set={highlight === set.id ? set.id : undefined}
                  >
                    <span className="history-index">
                      <Icon size={15} aria-hidden="true" />
                      {i + 1}
                    </span>
                    <div>
                      {set.done ? (
                        <span className="sr-only">{t.done}</span>
                      ) : draft ? (
                        <span className="history-meta">
                          {(session.status === "completed" || set.skipped) &&
                            t.skip + " · "}
                          {workoutText[locale].draft}
                        </span>
                      ) : (
                        <b>{t.skip}</b>
                      )}
                      {result.map((text, part) => (
                        <b key={part}>
                          {result.length > 1 && `${part + 1}. `}
                          {text}
                        </b>
                      ))}
                      <p className="history-meta">
                        {setLabels(set, locale, view).join(" · ")}
                      </p>
                      {set.notes && <p className="history-note">{set.notes}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </>
  );
}

export function HistorySheet({
  current,
  locale,
  theme,
  close,
  children,
}: {
  current: HistoryRow;
  locale: Locale;
  theme: "dark" | "light";
  close: () => void;
  children?: React.ReactNode;
}) {
  const t = copy[locale],
    labels = dates(locale);
  return (
    <Sheet
      title={current.session.data.title || t.workout}
      locale={locale}
      theme={theme}
      label={libraryText[locale].close}
      onClose={close}
    >
      <div className="history-detail">
        <p className="history-meta">
          <time
            dateTime={current.time ? current.session.startedAt : current.date}
          >
            {labels.day(current.date)}
            {current.time && " · " + current.time}
          </time>{" "}
          · {current.timeZone}
        </p>
        {current.session.timeZone !== current.timeZone && (
          <p className="history-meta">{t.noZone}</p>
        )}
        <dl className="history-stats">
          <div>
            <dt>{t.done}</dt>
            <dd>{current.done}</dd>
          </div>
          <div>
            <dt>{t.skipped}</dt>
            <dd>{current.skipped}</dd>
          </div>
          <div>
            <dt>{t.duration}</dt>
            <dd>{current.duration ?? "—"}</dd>
          </div>
        </dl>
        {children}
        <PlanStamp session={current.session} locale={locale} />
        <SessionDetails session={current.session} locale={locale} />
      </div>
    </Sheet>
  );
}

export function History({
  history,
  locale,
  theme,
  timeZone,
  busy,
  active,
  onRepeat,
  onEdit,
  onSummary,
}: Props) {
  const t = copy[locale];
  const labels = useMemo(() => dates(locale), [locale]);
  const rows = useMemo(() => historyRows(history), [history]);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(5);
  const [detail, open] = useState<string | null>(null);
  const current = rows.find((row) => row.session.id === detail);
  const visible = rows.filter((row) => row.date.startsWith(filter));
  const today = localStart(new Date(), timeZone).date;
  const month = (filter || rows[0]?.date || today).slice(0, 7);
  const { days, offset } = monthGrid(month);
  const count = new Map<string, number>();
  for (const row of rows) count.set(row.date, (count.get(row.date) ?? 0) + 1);
  const label = !filter
    ? t.all
    : filter.length === 7
      ? labels.month(filter)
      : labels.day(filter);
  function choose(key: string) {
    setFilter(key);
    setLimit(5);
  }
  if (!rows.length) return null;
  return (
    <section className="workout-history">
      <div className="history-head">
        <h2>{t.title}</h2>
        <p>{t.limit}</p>
      </div>
      <div className="history-grid">
        <Panel className="history-calendar">
          <div className="history-month">
            <h3 aria-live="polite">{labels.month(month)}</h3>
            <button
              type="button"
              aria-label={t.prev}
              onClick={() => choose(shiftMonth(month, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              aria-label={t.next}
              disabled={
                month >= today.slice(0, 7) &&
                !rows.some((row) => row.date.slice(0, 7) > month)
              }
              onClick={() => choose(shiftMonth(month, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="history-days">
            {t.weekdays.map((name) => (
              <span key={name} aria-hidden="true">
                {name}
              </span>
            ))}
            {days.map((date, i) => {
              const n = count.get(date) ?? 0;
              return (
                <button
                  key={date}
                  type="button"
                  className="history-day"
                  data-date={date}
                  style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                  aria-current={date === today ? "date" : undefined}
                  aria-pressed={date === filter}
                  disabled={!n}
                  aria-label={`${labels.day(date)} · ${t.count} ${n}`}
                  onClick={() => choose(filter === date ? "" : date)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </Panel>
        <Panel className="history-log">
          <div className="history-log-heading">
            <h3 aria-live="polite">
              {label} <span>· {visible.length}</span>
            </h3>
            {filter && (
              <button type="button" onClick={() => choose("")}>
                <X size={15} />
                {t.all}
              </button>
            )}
          </div>
          {!visible.length && <p className="history-meta">{t.empty}</p>}
          <ul>
            {visible
              .slice(0, limit)
              .map(({ session, date, time, duration, done, skipped }) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className="history-row"
                    data-history-session={session.id}
                    aria-haspopup="dialog"
                    onClick={() => open(session.id)}
                  >
                    <time dateTime={date} className="history-date">
                      <b>{Number(date.slice(8))}</b>
                      {labels.short(date)}
                    </time>
                    <span className="history-caption">
                      <b>{session.data.title || t.workout}</b>
                      {session.plan && (
                        <small>
                          {session.plan.programName} · v
                          {session.plan.reference.version}
                          {session.plan.deload
                            ? " · " + programText[locale].deload
                            : ""}
                        </small>
                      )}
                      <small>
                        {date.slice(0, 4)}
                        {time && " · " + time} · {t.sets} {done}/
                        {done + skipped}
                      </small>
                    </span>
                    {duration && (
                      <span className="history-time">
                        <Timer size={15} aria-hidden="true" />
                        <span className="sr-only">{t.duration}</span>
                        {duration}
                      </span>
                    )}
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
          </ul>
          {limit < visible.length && (
            <Button
              variant="outline"
              className="history-more"
              onClick={() => setLimit((n) => n + 5)}
            >
              {t.more}
            </Button>
          )}
        </Panel>
      </div>
      {current && (
        <HistorySheet
          current={current}
          locale={locale}
          theme={theme}
          close={() => open(null)}
        >
          <div className="history-actions">
            <Button
              disabled={busy || active}
              onClick={() => {
                open(null);
                onRepeat(current.session);
              }}
            >
              <Repeat2 size={17} />
              {t.repeat}
            </Button>
            <Button
              variant="outline"
              disabled={busy || active}
              onClick={() => {
                open(null);
                onEdit(current.session);
              }}
            >
              <Pencil size={16} />
              {t.edit}
            </Button>
          </div>
          <Button
            variant="outline"
            data-open-summary
            onClick={() => {
              open(null);
              onSummary(current.session.id);
            }}
          >
            {summaryText[locale].open}
          </Button>
          {active && <p className="history-meta">{t.active}</p>}
        </HistorySheet>
      )}
    </section>
  );
}
