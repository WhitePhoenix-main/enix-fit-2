import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  Dumbbell,
  House,
  Layers3,
  LibraryBig,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { Panel, Wordmark } from "@enix/ui";
import { libraryText } from "@enix/i18n";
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
              key === screen || (screen === "library" && key === "workout")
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
export function Dashboard({ state }: { state: AccountState }) {
  const { t, screen, profile } = state;
  if (!profile) return null;
  const { locale, theme, unit, timeZone, displayName } = profile;
  const { week, date } = calendarAt(new Date(), locale, timeZone);
  const demo =
    "/demo?" +
    new URLSearchParams({
      concept: "carbon",
      theme,
      lang: locale,
      unit,
      screen:
        screen === "progress"
          ? "progress"
          : screen === "plans"
            ? "home"
            : "workout",
    });
  if (screen === "workout" || screen === "plans" || screen === "progress") {
    const [Icon, title, detail] =
      screen === "workout"
        ? [Dumbbell, t.empty, t.previewDescription]
        : screen === "plans"
          ? [Layers3, t.emptyPlans, t.plansInfo]
          : [ChartNoAxesCombined, t.emptyProgress, t.progressInfo];
    return (
      <>
        <div className="account-title">
          <p>{date}</p>
          <h1 tabIndex={-1}>{t[screen]}</h1>
        </div>
        <Panel className="empty-section">
          <Icon size={34} aria-hidden="true" />
          <h2>{title}</h2>
          <p>{detail}</p>
          {screen === "workout" && (
            <a className="btn primary" href="#library">
              <LibraryBig size={18} />
              {libraryText[locale].open}
            </a>
          )}
          <a
            href={demo}
            className={screen === "workout" ? "btn outlined" : "btn primary"}
          >
            {t.openDemo}
            <ArrowUpRight size={18} />
          </a>
        </Panel>
      </>
    );
  }
  return (
    <>
      <div className="account-title">
        <p>{date}</p>
        <h1 tabIndex={-1}>
          {t.hello}, {displayName}
        </h1>
      </div>
      <div className="home-grid">
        <section className="account-hero">
          <p className="kicker">{t.ready}</p>
          <h2>{t.first}</h2>
          <a href="#workout" className="btn primary">
            {t.open}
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
                aria-current={current ? "date" : undefined}
              >
                <span>{label}</span>
                <b>{day}</b>
              </time>
            ))}
          </div>
          <p>{t.emptyWeek}</p>
        </Panel>
        <Panel className="account-history">
          <h2>{t.history}</h2>
          <div className="blank-history">
            <Dumbbell size={28} />
            <h3>{t.empty}</h3>
            <p>{t.after}</p>
          </div>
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
      <div className="privacy">
        <LockKeyhole size={15} />
        {t.closed}
      </div>
    </>
  );
}
