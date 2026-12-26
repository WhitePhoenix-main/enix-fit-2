import type { WorkoutSession } from "@enix/api-client";
import {
  homeText,
  libraryText,
  summaryText,
  workoutText,
  type Locale,
} from "@enix/i18n";
import { Button, Sheet } from "@enix/ui";
import { CloudOff } from "lucide-react";
import type { AccountState } from "../account/session";
import { asClock } from "./model";
import type { Journal } from "./useJournal";
import { localStart, setResult } from "./historyModel";
import {
  workoutSummary,
  type SummaryVolume,
  type SummaryChange,
} from "./summaryModel";
import { NextTarget } from "./NextTarget";
import "./summary.css";

type Props = {
  session: WorkoutSession;
  journal: Journal;
  state: AccountState;
  close: () => void;
};

function number(value: number, locale: Locale) {
  return value.toLocaleString(locale, { maximumFractionDigits: 3 });
}

function repLabel(value: number, locale: Locale) {
  return Math.abs(value) === 1
    ? homeText[locale].rep
    : workoutText[locale].reps;
}

function loadLabel(load: string, locale: Locale) {
  const loads = summaryText[locale].volume;
  return loads[load as keyof typeof loads];
}

function spotlight(session: WorkoutSession, locale: Locale) {
  const working = session.data.entries.flatMap((entry) => {
    const sets = entry.sets.filter(
      (s) => s.done && !s.skipped && s.kind === "work",
    );
    return sets.length ? [{ entry, sets }] : [];
  });
  const lift = working[0];
  if (!lift || working.length !== 1) return null;
  const snapshot = session.snapshots.find(
    (s) =>
      s.entryId === lift.entry.id && s.exerciseId === lift.entry.exerciseId,
  );
  const first = lift.sets[0]!;
  if (
    !snapshot ||
    lift.sets.some(
      (s) =>
        s.structure !== "regular" ||
        s.side !== "both" ||
        s.amrap ||
        s.role !== "normal" ||
        s.weight !== first.weight ||
        s.durationSeconds !== null ||
        s.distanceMeters !== null ||
        s.reps === null,
    )
  )
    return null;
  const counts = lift.sets.map((s) => s.reps);
  const same = counts.every((n) => n === first.reps);
  if (!same && counts.length > 4) return null;
  const t = workoutText[locale];
  const unit = session.unit === "kg" ? t.kg : t.lb;
  const mass =
    first.weight === null ? "" : number(first.weight, locale) + " " + unit;
  const reps =
    (same
      ? (counts.length === 1 ? "" : counts.length + " × ") + first.reps
      : counts.join(" / ")) +
    (mass ? "" : " " + (same ? repLabel(first.reps!, locale) : t.reps));
  return {
    exercise: snapshot[locale],
    result: mass ? mass + (counts.length === 1 ? " × " : " · ") + reps : reps,
  };
}

function Volume({ row, locale }: { row: SummaryVolume; locale: Locale }) {
  const t = workoutText[locale];
  const values = [
    row.work !== null
      ? number(row.work, locale) + " " + (row.unit === "kg" ? t.kg : t.lb)
      : row.reps
        ? number(row.reps, locale) + " " + repLabel(row.reps, locale)
        : "",
    row.durationSeconds ? asClock(row.durationSeconds * 1000) : "",
    row.distanceMeters
      ? number(row.distanceMeters, locale) + " " + t.meters
      : "",
  ].filter(Boolean);
  return (
    <div data-summary-volume={row.load}>
      <dt>{loadLabel(row.load, locale)}</dt>
      <dd>{values.join(" · ") || "—"}</dd>
    </div>
  );
}

function Change({
  session,
  source,
  change,
  locale,
}: {
  session: WorkoutSession;
  source?: WorkoutSession;
  change: SummaryChange;
  locale: Locale;
}) {
  const t = workoutText[locale],
    labels = summaryText[locale];
  const current = session.data.entries
    .flatMap((e) => e.sets)
    .find((set) => set.id === change.setId);
  const prior = source?.data.entries
    .flatMap((e) => e.sets)
    .find((set) => set.id === change.sourceSetId);
  if (!source || !current || !prior) return null;
  const { timeZone } = localStart(
    new Date(change.sourceStartedAt),
    source.timeZone,
  );
  const date = new Intl.DateTimeFormat(locale, {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(change.sourceStartedAt));
  const unit =
    change.metric === "reps"
      ? repLabel(change.value, locale)
      : session.unit === "kg"
        ? t.kg
        : t.lb;
  const side =
    current.side === "left"
      ? labels.left
      : current.side === "right"
        ? labels.right
        : "";
  return (
    <section
      className="summary-comparison"
      data-summary-change
      data-source={source.id}
    >
      <div>
        <h3>{labels.change}</h3>
        <strong>
          {change.value === 0
            ? labels.same
            : (change.value > 0 ? "+" : "") +
              number(change.value, locale) +
              " " +
              unit}
        </strong>
      </div>
      <p>
        {[change.exercise[locale], side, t.set + " " + change.setNumber]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="summary-note">
        <time dateTime={change.sourceStartedAt}>{date}</time> ·{" "}
        {setResult(prior, source.unit, locale).join(" + ")} →{" "}
        {setResult(current, session.unit, locale).join(" + ")}
      </p>
    </section>
  );
}

export function Summary({ session, journal, state, close }: Props) {
  const { locale, theme } = state.profile!;
  const t = workoutText[locale],
    label = summaryText[locale];
  const history = journal.data?.history ?? [];
  const result = workoutSummary(session, history);
  const headline = spotlight(session, locale);
  const source = history.find((s) => s.id === result.change?.sourceId);
  const pending =
    journal.queued ||
    journal.blocked ||
    !!journal.failure ||
    !!journal.error ||
    state.offline ||
    state.localOnly ||
    (!!state.storage.local && state.storage.local.phase !== "ready");
  function backToHistory() {
    close();
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        '[data-history-session="' + CSS.escape(session.id) + '"]',
      );
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    });
  }
  return (
    <Sheet
      title={t.finished}
      locale={locale}
      theme={theme}
      label={libraryText[locale].close}
      onClose={backToHistory}
    >
      <div className="workout-summary" data-summary={session.id}>
        <div className="summary-hero">
          {headline && <p className="kicker">{headline.exercise}</p>}
          <h3>{headline?.result ?? session.data.title}</h3>
          {journal.queued && (
            <span className="summary-sync">
              <CloudOff size={16} /> {label.offline}
            </span>
          )}
        </div>
        <dl className="summary-stats">
          <div>
            <dt>
              {t.done}
              <span className="sr-only"> · </span>
            </dt>
            <dd>{result.done}</dd>
          </div>
          <div>
            <dt>
              {t.skipped}
              <span className="sr-only"> · </span>
            </dt>
            <dd>{result.skipped}</dd>
          </div>
          <div>
            <dt>{label.time}</dt>
            <dd data-summary-time>
              {result.durationMs === null ? "—" : asClock(result.durationMs)}
            </dd>
          </div>
        </dl>
        <section className="summary-volume">
          <h3>
            {label.measured}
            {result.volumes.some((row) => row.work !== null) && (
              <small>{label.formula}</small>
            )}
          </h3>
          {result.volumes.length ? (
            <dl>
              {result.volumes.map((row) => (
                <Volume key={row.load} row={row} locale={locale} />
              ))}
            </dl>
          ) : (
            <p className="summary-note">{label.noVolume}</p>
          )}
        </section>
        {result.change ? (
          <Change
            session={session}
            source={source}
            change={result.change}
            locale={locale}
          />
        ) : (
          <p data-summary-reason={result.reason} className="summary-note">
            {label.reason[result.reason]}
          </p>
        )}
        {session.plan ? (
          pending ? (
            <p className="summary-note" role="status" data-summary-pending>
              {label.pending}
            </p>
          ) : (
            <NextTarget
              session={session}
              history={history}
              state={state}
              close={close}
            />
          )
        ) : (
          <p className="summary-note">{label.free}</p>
        )}
        <Button
          variant={session.plan && !pending ? "quiet" : "primary"}
          onClick={backToHistory}
        >
          {t.closeEdit}
        </Button>
      </div>
    </Sheet>
  );
}
