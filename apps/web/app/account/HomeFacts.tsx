import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CloudCheck,
  CloudOff,
  Smartphone,
} from "lucide-react";
import { Panel } from "@enix/ui";
import type { Profile, ProgramView } from "@enix/api-client";
import { accountText, homeText, offlineText, workoutText } from "@enix/i18n";
import type { HistoryRow } from "../training/historyModel";
import { HistorySheet } from "../training/History";
import { canOpenOffline } from "../offline/vault";
import type { AccountState } from "./session";
import type { calendarAt } from "./calendar";
import { weekFacts } from "./homeModel";

export function DeviceAccess({ state }: { state: AccountState }) {
  const { device, available } = state.storage;
  const { locale, timeZone } = state.profile!;
  const t = homeText[locale],
    o = offlineText[locale];
  const ready = !!device && canOpenOffline(device.grant);
  const Icon = ready ? CloudCheck : device ? CloudOff : Smartphone;
  return (
    <a
      className="home-device"
      href="#profile/device"
      data-home-offline={
        ready ? "ready" : device ? "expired" : available ? "locked" : "setup"
      }
    >
      <Icon size={18} />
      <span>
        <b>{ready ? o.until : t.offline}</b>
        {device && ready ? (
          <time
            dateTime={device.grant.validUntil}
            aria-label={
              o.until +
              " " +
              new Date(device.grant.validUntil).toLocaleString(locale, {
                timeZone,
              })
            }
          >
            {new Intl.DateTimeFormat(locale, {
              timeZone,
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }).format(new Date(device.grant.validUntil))}
          </time>
        ) : (
          <small>{device ? t.expired : available ? t.locked : t.setup}</small>
        )}
      </span>
      <ChevronRight size={15} />
    </a>
  );
}

type Week = ReturnType<typeof calendarAt>["week"];
export function WeekStrip({
  rows,
  week,
  profile,
  program,
}: {
  rows: HistoryRow[];
  week: Week;
  profile: Profile;
  program?: ProgramView | null;
}) {
  const { locale } = profile;
  const t = accountText[locale],
    copy = homeText[locale];
  const facts = weekFacts(rows, week);
  const skipped =
    program?.slots.filter(
      (s) =>
        s.status === "skipped" && s.date && week.some((d) => d.date === s.date),
    ).length ?? 0;
  const range = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).formatRange(new Date(week[0]!.date), new Date(week[6]!.date));
  return (
    <Panel className="account-week today-week" data-home-week>
      <div className="today-row">
        <h2>{t.week}</h2>
        <span>{range}</span>
      </div>
      <div className="account-weekdays">
        {week.map(({ date, label, day, current }) => {
          const done = facts.dates.has(date);
          const planned = program?.slots.some(
            (s) => s.date === date && s.status === "pending",
          );
          return (
            <time
              key={date}
              dateTime={date}
              aria-current={current ? "date" : undefined}
              data-done={done || undefined}
              data-planned={planned || undefined}
            >
              <span>{label}</span>
              <b>
                {done ? (
                  <>
                    <Check size={18} strokeWidth={3} aria-hidden />
                    <span className="sr-only">
                      {day} · {copy.trained}
                    </span>
                  </>
                ) : (
                  day
                )}
              </b>
              {planned && <span className="sr-only">{copy.planned}</span>}
            </time>
          );
        })}
      </div>
      <dl className="today-metrics">
        <div>
          <dt>{copy.weekly}</dt>
          <dd>{facts.sessions}</dd>
        </div>
        <div>
          <dt>{copy.time}</dt>
          <dd>
            {facts.minutes != null ? (
              <>
                {facts.minutes} <small>{copy.minutes}</small>
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt>{copy.sets}</dt>
          <dd>{facts.done}</dd>
        </div>
      </dl>
      {(rows.length >= 50 || skipped > 0) && (
        <p>
          {skipped > 0 && (
            <span data-week-skipped>
              {copy.missed} · {skipped}
            </span>
          )}
          {rows.length >= 50 && (
            <span className="week-coverage">{t.weekLimit}</span>
          )}
        </p>
      )}
    </Panel>
  );
}

export function LatestWorkout({
  rows,
  profile,
  active,
}: {
  rows: HistoryRow[];
  profile: Profile;
  active: boolean;
}) {
  const { locale, theme } = profile;
  const t = workoutText[locale],
    copy = homeText[locale];
  const [source, open] = useState<string | null>(null);
  const current = source ? rows.find((row) => row.session.id === source) : null;
  return (
    <Panel className="today-last">
      <div className="today-row">
        <h2>{rows.length === 1 ? t.recent : t.history}</h2>
        {!active && (
          <a
            href="#workout"
            aria-label={copy.history}
            title={copy.history}
            className="today-link"
          >
            <ArrowUpRight size={19} />
          </a>
        )}
      </div>
      <div className="today-records">
        {rows.slice(0, 2).map(({ session, date, duration, done }, i) => (
          <button
            type="button"
            className={i === 0 ? "last-workout" : "earlier-workout"}
            key={session.id}
            onClick={() => open(session.id)}
          >
            <time dateTime={date}>
              {new Intl.DateTimeFormat(locale, {
                timeZone: "UTC",
                day: "numeric",
                month: "short",
                ...(date.slice(0, 4) !== new Date().getFullYear().toString()
                  ? { year: "numeric" }
                  : {}),
              }).format(new Date(date + "T00:00:00Z"))}
            </time>
            <span>
              <strong>{session.data.title}</strong>
              <small>
                {copy.sets} · {done}
                {duration && "  ·  " + duration}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
      </div>
      {current && (
        <HistorySheet
          current={current}
          locale={locale}
          theme={theme}
          close={() => open(null)}
        />
      )}
    </Panel>
  );
}
