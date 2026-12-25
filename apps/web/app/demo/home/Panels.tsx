import {
  ArrowRight,
  Check,
  ChevronRight,
  History,
  TrendingUp,
} from "lucide-react";
import { Button, Panel } from "@enix/ui";
import { accountText, engineText, workoutText } from "@enix/i18n";
import type { Entry, Options, Sample } from "./sample";

type Content = {
  settings: Options;
  data: Sample;
  history: Entry[];
  active: boolean;
  finished: boolean;
  accepted: boolean;
  decided: boolean;
  onStart: () => void;
  onChoice: () => void;
  onHistory: (entry: Entry) => void;
};

export function DashboardPanels({
  settings,
  data,
  history,
  active,
  finished,
  accepted,
  decided,
  onStart,
  onChoice,
  onHistory,
  day,
  selectDay,
  paused,
  marks,
  onPlan,
}: Content & {
  day: number;
  selectDay: (day: number) => void;
  paused: boolean;
  marks: number;
  onPlan: () => void;
}) {
  const { lang, variant } = settings;
  const {
    t,
    labels,
    previous,
    today,
    target,
    offer,
    plan,
    date,
    mass,
    increase,
  } = data;
  const w = workoutText[lang],
    e = engineText[lang];
  const weekly = variant === "b",
    focus = variant === "c";
  const calendar = weekly && !active;
  const selected = calendar ? day : 12;
  const completed = history.find((row) => row.day === selected);
  const rest = !completed && selected !== 12;
  const suggest = focus && !active && !finished && !decided;
  const weekKg = history.reduce((sum, row) => sum + row.volume, 0);
  const goalLabel = accepted ? labels.increase : labels.plan;
  const status = paused ? w.paused : w.active;
  const heading = focus ? labels.next : weekly ? t.weekly : t.hello;
  const action = rest
    ? { text: labels.today, run: () => selectDay(12) }
    : completed
      ? { text: t.details, run: () => onHistory(completed) }
      : suggest
        ? { text: labels.choose, run: onChoice }
        : { text: active ? w.resume : w.start, run: onStart };
  const week = (
    <Panel className="hc-week">
      <div className="hc-title">
        <h2>{weekly ? t.goal : t.weekly}</h2>
        {weekly ? (
          <strong data-week-count>{history.length} / 3</strong>
        ) : (
          <small>{t.weekOf}</small>
        )}
      </div>
      {weekly && (
        <progress value={history.length} max={3} aria-label={t.goal} />
      )}
      <div className="hc-days">
        {t.weekdays.map((weekday, index) => {
          const number = index + 7;
          const done = history.some((row) => row.day === number);
          const statusLabel = done
            ? t.completed
            : number === 12
              ? active
                ? status
                : accountText[lang].today
              : t.break;
          const content = (
            <>
              <span>{weekday} </span>
              <b>
                {number}
                {done && <Check size={13} strokeWidth={3} aria-hidden />}
              </b>
              <span className="hc-reader"> · {statusLabel}</span>
            </>
          );
          return calendar ? (
            <button
              key={number}
              data-day={number}
              data-done={done}
              aria-pressed={selected === number}
              aria-current={number === 12 ? "date" : undefined}
              onClick={() => selectDay(number)}
            >
              {content}
            </button>
          ) : (
            <time
              key={number}
              dateTime={"2026-12-" + String(number).padStart(2, "0")}
              data-done={done}
              aria-current={number === 12 ? "date" : undefined}
            >
              {content}
            </time>
          );
        })}
      </div>
      <div className="hc-totals">
        <div>
          {weekly ? (
            <>
              <small>
                {finished ? t.sessions : active ? status : labels.upcoming}
              </small>
              <strong>{finished ? history.length : date(12)}</strong>
            </>
          ) : (
            <>
              <small>{t.goal}</small>
              <strong data-week-count>{history.length} / 3</strong>
            </>
          )}
        </div>
        <div>
          <small>{t.total}</small>
          <strong>{mass(weekKg)}</strong>
        </div>
      </div>
    </Panel>
  );
  return (
    <>
      <div className="hc-intro">
        <div>
          <p>{weekly ? t.weekOf : t.today}</p>
          <h1>{heading}</h1>
        </div>
        <button data-plan onClick={onPlan}>
          {t.split}
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="hc-grid">
        {weekly && week}
        <section data-hero className="hc-hero" aria-live="polite">
          {rest ? (
            <>
              <p className="hc-kicker">{date(selected)}</p>
              <h2>{t.break}</h2>
              <p>
                {labels.dayA} · {date(12)}
              </p>
            </>
          ) : completed ? (
            <>
              <p className="hc-kicker">
                {t.completed} · {date(selected)}
              </p>
              <h2>{completed.title}</h2>
              <strong>{completed.load}</strong>
            </>
          ) : (
            <>
              <p className="hc-kicker">
                {active
                  ? status
                  : suggest
                    ? e.title + " · " + e.status.suggest
                    : weekly
                      ? date(12) + " · " + labels.dayA
                      : labels.dayA}
              </p>
              <h2>{t.lift}</h2>
              <strong data-proposed-load={suggest ? "" : undefined}>
                {suggest ? offer.load : active ? today.load : target}
              </strong>
              <p>
                {active
                  ? w.done + " · " + marks + " / 2"
                  : suggest
                    ? labels.plan + " · " + plan
                    : goalLabel}
              </p>
            </>
          )}
          <Button
            data-goal={suggest || undefined}
            data-start={(!rest && !completed && !suggest) || undefined}
            onClick={action.run}
          >
            {action.text}
            <ArrowRight size={19} />
          </Button>
        </section>

        {!weekly && week}

        <Panel className="hc-insight">
          <div className="hc-title">
            <h2>
              {suggest
                ? labels.reason + " " + increase + "?"
                : t.trend + " · " + t.lift}
            </h2>
            <TrendingUp aria-hidden size={21} />
          </div>
          {suggest ? (
            <>
              <div className="hc-comparison">
                <div>
                  <small>
                    {t.previous} · {date(previous.day)}
                  </small>
                  <strong data-last-load>{previous.load}</strong>
                </div>
                <ArrowRight size={18} />
                <div>
                  <small>{e.proposal}</small>
                  <strong>{offer.load}</strong>
                </div>
              </div>
              <p>
                {labels.chooseHint} {labels.gym}
              </p>
              <Button
                className="hc-link"
                data-start
                variant="quiet"
                onClick={onStart}
              >
                {labels.keep} · {mass(50)} <ArrowRight size={17} />
              </Button>
            </>
          ) : (
            <>
              <dl>
                <div>
                  <dt>
                    {t.previous} · {date(previous.day)}
                  </dt>
                  <dd data-last-load>{previous.load}</dd>
                </div>
                <div className="hc-plan-row">
                  <dt>{labels.plan}</dt>
                  <dd>{plan}</dd>
                </div>
              </dl>
              {active || finished ? (
                <p className="hc-fact">
                  {finished ? t.ended : status} · {today.load}
                </p>
              ) : (
                <button data-goal className="hc-suggest" onClick={onChoice}>
                  <span>{decided ? labels.change : e.title}</span>
                  <strong data-proposed-load>
                    {decided ? target : offer.load}
                  </strong>
                  <ChevronRight size={18} />
                </button>
              )}
            </>
          )}
        </Panel>

        <Panel className="hc-history">
          <div className="hc-title">
            <h2>{t.history}</h2>
            <History size={20} aria-hidden />
          </div>
          {history.slice(0, 2).map((row) => (
            <button
              key={row.day}
              data-history={row.day}
              onClick={() => onHistory(row)}
            >
              <time dateTime={"2026-12-" + String(row.day).padStart(2, "0")}>
                <b>{row.day}</b>
                <small>{t.dec}</small>
              </time>
              <span>
                {row.title}
                <small>{row.load}</small>
              </span>
              <ChevronRight size={19} />
            </button>
          ))}
        </Panel>
      </div>
    </>
  );
}
