import {
  ChartNoAxesCombined,
  Dumbbell,
  House,
  Layers3,
  UserRound,
} from "lucide-react";
import { Wordmark } from "@enix/ui";
import type { Journal } from "../training/useJournal";
import { Training } from "../training/Training";
import { Programs } from "../programs/Programs";
import { Progress } from "../analytics/Progress";
import { Body } from "../body/Body";
import { calendarAt } from "./calendar";
import type { AccountState } from "./session";
import { Home } from "./Home";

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
  const { screen, profile } = state;
  if (!profile) return null;
  const { locale, timeZone } = profile;
  const { date } = calendarAt(new Date(), locale, timeZone);
  if (screen === "plans")
    return (
      <Programs
        key={state.engineFor ? "engine/" + state.engineFor : state.programId}
        state={state}
        journal={journal}
        date={date}
      />
    );
  if (screen === "workout")
    return (
      <Training
        state={state}
        offline={state.offline && !journal.protected}
        date={date}
        journal={journal}
      />
    );
  if (screen === "body")
    return <Body key={profile.id} date={date} state={state} />;
  if (screen === "progress" || screen === "subscription")
    return (
      <Progress key={profile.id + "/" + timeZone} state={state} date={date} />
    );
  return <Home state={state} journal={journal} />;
}
