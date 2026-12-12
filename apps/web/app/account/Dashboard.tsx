import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  Dumbbell,
  House,
  Layers3,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { Panel, Wordmark, Notice, Button } from "@enix/ui";
import { workoutText } from "@enix/i18n";
import { type Journal } from "../training/useJournal";
import { Training } from "../training/Training";
import { Programs } from "../programs/Programs";
import { Progress } from "../analytics/Progress";
import { Body } from "../body/Body";
import { stats } from "../training/model";
import { localStart } from "../training/historyModel";
import { calendarAt } from "./calendar";
import type { AccountState } from "./session";

const sections = [
  ["home", House],
  ["workout", Dumbbell],
  ["plans", Layers3],
  ["progress", ChartNoAxesCombined],
  ["profile", UserRound],
] as const;

export function Navigation({ state }: { state: AccountState }) {
  const { t, screen, profile } = state;
  return (
    <>
      <header className="mobile-header">
        <a href="#home" className="wordmark">
          <Wordmark />
        </a>
        <a href="#profile" aria-label={t.profile} className="account-avatar">
          {Array.from(profile!.displayName)[0]?.toUpperCase()}
        </a>
      </header>
      <nav className="account-nav" aria-label={t.menu}>
        <a href="#home" className="wordmark">
          <Wordmark />
        </a>
        {sections.map(([key, Icon]) => (
          <a
            key={key}
            href={"#" + key}
            data-section={key}
            aria-current={
              key === screen ||
              (screen === "library" && key === "workout") ||
              (screen === "body" && key === "progress") ||
              ((screen === "friends" ||
                screen === "coach" ||
                screen === "subscription" ||
                screen === "data") &&
                key === "profile")
                ? "page"
                : undefined
            }
          >
            <Icon size={21} />
            {t[key]}
          </a>
        ))}
        <a className="nav-identity" href="#profile">
          <span className="account-avatar">
            {Array.from(profile!.displayName)[0]?.toUpperCase()}
          </span>
          <span>
            <b>{profile!.displayName}</b>
            <small>{t.closed}</small>
          </span>
        </a>
      </nav>
    </>
  );
}
export function Dashboard({
  state,
  journal,
}: {
  state: AccountState;
  journal: Journal;
}) {
  const { t, screen, profile } = state;
  if (!profile) return null;
  const { locale, theme, unit, timeZone, displayName } = profile;
  const copy = workoutText[locale];
  const { week, date } = calendarAt(new Date(), locale, timeZone);
  if (screen === "plans")
    return (
      <Programs
        key={state.programId}
        state={state}
        journal={journal}
        date={date}
      />
    );
  if (screen === "workout")
    return (
      <Training
        profile={profile}
        offline={state.offline && !journal.protected}
        date={date}
        journal={journal}
      />
    );
  if (screen === "body")
    return <Body key={profile.id} date={date} state={state} />;
  if (screen === "progress") return <Progress state={state} date={date} />;
  const demo =
    "/demo?" +
    new URLSearchParams({
      concept: "carbon",
      theme,
      lang: locale,
      unit,
      screen: "workout",
    });
  const active = journal.data?.active;
  const last = journal.data?.history[0];
  const dates =
    journal.data?.history.map(
      (session) =>
        localStart(new Date(session.startedAt), session.timeZone).date,
    ) ?? [];
  const sessions = dates.filter((d) =>
    week.some((day) => day.date === d),
  ).length;
  return (
    <>
      <div className="account-title">
        <p>{date}</p>
        <h1 tabIndex={-1}>
          {t.hello}, {displayName}
        </h1>
      </div>
      {!journal.data ? (
        journal.error ? (
          <Notice kind="error">
            {copy.failed}
            <Button onClick={() => void journal.reload()}>{t.retry}</Button>
          </Notice>
        ) : (
          <Notice kind="loading">{copy.loading}</Notice>
        )
      ) : (
        <div className="home-grid">
          <section className="account-hero">
            <p className="kicker">
              {active
                ? active.status === "paused"
                  ? copy.paused
                  : copy.active
                : t.ready}
            </p>
            <h2>{active?.data.title ?? (last ? copy.next : t.first)}</h2>
            <a href="#workout" className="btn primary">
              {active ? copy.open : t.open}
              <ArrowRight size={19} />
            </a>
          </section>
          <Panel className="account-week">
            <h2>
              {t.week}
              <CalendarDays size={20} />
            </h2>
            <div className="account-weekdays">
              {week.map(({ label, day, current, date }) => (
                <time
                  key={date}
                  dateTime={date}
                  data-trained={dates.includes(date) || undefined}
                  aria-current={current ? "date" : undefined}
                >
                  <span>{label}</span>
                  <b>{day}</b>
                </time>
              ))}
            </div>
            <p>
              {sessions ? copy.completedCount + " · " + sessions : t.emptyWeek}
              {dates.length >= 50 && (
                <span className="week-coverage">{t.weekLimit}</span>
              )}
            </p>
          </Panel>
          <Panel className="account-history">
            <h2>{t.history}</h2>
            {last ? (
              <a href="#workout" className="last-workout">
                <span>
                  {copy.recent} ·{" "}
                  <time dateTime={dates[0]}>
                    {new Intl.DateTimeFormat(
                      locale === "ru" ? "ru-RU" : "en-US",
                      { timeZone: "UTC", dateStyle: "medium" },
                    ).format(new Date(dates[0] + "T00:00:00Z"))}
                  </time>
                </span>
                <h3>{last.data.title}</h3>
                <span>
                  {copy.done} · {stats(last.data).done}
                  <ArrowRight size={18} />
                </span>
              </a>
            ) : (
              <div className="blank-history">
                <Dumbbell size={28} />
                <h3>{t.empty}</h3>
                <p>{t.after}</p>
              </div>
            )}
          </Panel>
          <Panel className="preview-link">
            <h2>
              {t.preview}
              <ArrowUpRight size={18} />
            </h2>
            <p>{t.previewDescription}</p>
            <a className="btn outlined" href={demo}>
              {t.tryDemo}
              <ArrowRight size={18} />
            </a>
          </Panel>
        </div>
      )}
      <div className="privacy">
        <LockKeyhole size={15} />
        {t.closed}
      </div>
    </>
  );
}
