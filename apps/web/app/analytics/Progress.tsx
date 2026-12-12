"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarRange,
  ChartNoAxesCombined,
  Check,
  RefreshCw,
} from "lucide-react";
import {
  AccountError,
  getAnalytics,
  getSession,
  type Profile,
} from "@enix/api-client";
import { libraryText, reportText } from "@enix/i18n";
import { Button, Field, Notice, Panel, Sheet } from "@enix/ui";
import type { AccountState } from "../account/session";
import { SessionDetails } from "../training/History";
import { PlanStamp } from "../programs/Targets";
import { todayInZone } from "../programs/schedule";
import { AnalyticsView } from "./AnalyticsView";
import { datePair, periods, preset, rangeState, type Ranges } from "./ranges";
import "./progress.css";

type Source = { sessionId: string; revision: number; setId?: string };
function Evidence({
  profile,
  source,
  close,
  refresh,
  recheck,
}: {
  profile: Profile;
  source: Source;
  close: () => void;
  refresh: () => void;
  recheck: () => void;
}) {
  const { id, locale, theme } = profile;
  const t = reportText[locale];
  const query = useQuery({
    queryKey: ["analytics-source", id, source.sessionId, source.revision],
    queryFn: () => getSession(id, source.sessionId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (
      query.error instanceof AccountError &&
      [401, 403, 409].includes(query.error.status)
    )
      recheck();
  }, [query.error, recheck]);
  const session = query.error ? undefined : query.data;
  const current =
    session?.status === "completed" &&
    session.revision === source.revision &&
    session.id === source.sessionId;
  useEffect(() => {
    if (!current || !source.setId) return;
    document
      .querySelector<HTMLElement>("[data-source-set]")
      ?.scrollIntoView({ block: "center" });
  }, [current, source]);
  return (
    <Sheet
      title={current ? session.data.title : t.source}
      theme={theme}
      locale={locale}
      label={libraryText[locale].close}
      onClose={close}
    >
      <div className="history-detail" data-analytics-evidence>
        {query.isLoading ? (
          <Notice kind="loading">{t.loading}</Notice>
        ) : query.error ? (
          <Notice kind="error">
            {t.failed}
            <Button onClick={() => void query.refetch()}>{t.retry}</Button>
          </Notice>
        ) : !current ? (
          <Notice kind="error">
            {t.changed}
            <Button data-source-refresh onClick={refresh}>
              {t.retry}
            </Button>
          </Notice>
        ) : (
          <>
            <p className="history-meta">
              <time dateTime={session.startedAt}>
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: session.timeZone,
                }).format(new Date(session.startedAt))}
              </time>{" "}
              · {session.timeZone}
            </p>
            <PlanStamp session={session} locale={locale} />
            <SessionDetails
              session={session}
              locale={locale}
              highlight={source.setId}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}

function Filter({
  initial,
  profile,
  close,
  apply,
}: {
  initial: Ranges;
  profile: Profile;
  close: () => void;
  apply: (value: Ranges) => void;
}) {
  const [value, set] = useState(initial);
  const { locale, theme } = profile;
  const t = reportText[locale],
    info = rangeState(value);
  const control = (key: keyof Ranges, label: string) => (
    <Field
      name={key}
      type="date"
      label={label}
      value={value[key]}
      required
      min="1970-01-01"
      max="9998-12-31"
      onChange={(event) => set({ ...value, [key]: event.target.value })}
    />
  );
  return (
    <Sheet
      theme={theme}
      locale={locale}
      title={t.choose}
      label={libraryText[locale].close}
      onClose={close}
    >
      <form
        className="work-sheet report-form"
        data-date-form
        onSubmit={(event) => {
          event.preventDefault();
          if (info.valid) apply(value);
        }}
      >
        <fieldset>
          <legend>{t.period}</legend>
          <div>
            {control("from", t.from)}
            {control("to", t.to)}
          </div>
        </fieldset>
        <fieldset>
          <legend>{t.compare}</legend>
          <div>
            {control("compareFrom", t.from)}
            {control("compareTo", t.to)}
          </div>
        </fieldset>
        {!info.valid ? (
          <Notice kind="error">{t.rangeError}</Notice>
        ) : (
          <>
            {info.overlap && <p>{t.overlap}</p>}
            {info.different && <p>{t.lengths}</p>}
          </>
        )}
        <Button type="submit" disabled={!info.valid}>
          <Check size={18} />
          {t.apply}
        </Button>
        <Button variant="quiet" onClick={close}>
          {t.cancel}
        </Button>
      </form>
    </Sheet>
  );
}

export function Progress({
  state,
  date,
}: {
  state: AccountState;
  date: string;
}) {
  const {
    profile,
    offline,
    storage: { local },
    recheck,
  } = state;
  const { id, locale, timeZone } = profile!;
  const t = reportText[locale];
  const [length, select] = useState<number>(28);
  const [custom, setCustom] = useState<Ranges | null>(null);
  const [filter, show] = useState(false);
  const [source, open] = useState<Source | null>(null);
  const [today, setToday] = useState(() => todayInZone(timeZone));
  useEffect(() => {
    const update = () => setToday(todayInZone(timeZone));
    const timer = setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [timeZone]);
  const dates = custom ?? preset(today, length);
  const info = rangeState(dates);
  const pending = !!(
    local?.data.queue.length ||
    local?.issue ||
    local?.phase === "syncing"
  );
  const online = !offline && !pending && !state.localOnly;
  const query = useQuery({
    queryKey: ["analytics", id, dates],
    queryFn: ({ signal }) => getAnalytics(id, dates, signal),
    enabled: online,
    retry: false,
    gcTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    networkMode: "always",
  });
  const report = query.data;
  useEffect(() => {
    if (
      query.error instanceof AccountError &&
      [401, 403, 409].includes(query.error.status)
    )
      recheck();
  }, [query.error, recheck]);
  function refresh() {
    open(null);
    void query.refetch();
  }
  return (
    <div className="progress-screen">
      <header className="account-title report-heading">
        <div>
          <p>{date}</p>
          <h1 tabIndex={-1}>{t.title}</h1>
        </div>
        <Button
          variant="outline"
          aria-label={t.retry}
          disabled={!online || query.isFetching}
          data-report-refresh
          onClick={refresh}
        >
          <RefreshCw size={18} />
        </Button>
      </header>
      <div className="report-periods">
        <div className="report-presets" role="group" aria-label={t.period}>
          {periods.map((days, i) => (
            <button
              type="button"
              key={days}
              data-period={days}
              aria-pressed={custom === null && length === days}
              onClick={() => {
                select(days);
                setCustom(null);
              }}
            >
              {t.presets[i]}
            </button>
          ))}
          <button
            type="button"
            data-custom-period
            aria-pressed={custom !== null}
            onClick={() => show(true)}
          >
            <CalendarRange size={17} />
            {t.custom}
          </button>
        </div>
        <div className="report-dates">
          <div>
            <span>{t.period}</span>
            <b data-current-range>{datePair(locale, dates.from, dates.to)}</b>
          </div>
          <div>
            <span>{t.compare}</span>
            <b data-compare-range>
              {datePair(locale, dates.compareFrom, dates.compareTo)}
            </b>
          </div>
        </div>
        {(info.overlap || info.different) && (
          <p className="report-note">
            {[info.overlap && t.overlap, info.different && t.lengths]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
      </div>
      {!online ? (
        <Notice kind="offline">{pending ? t.pending : t.offline}</Notice>
      ) : query.error ? (
        <Notice kind="error">
          {t.failed}
          <Button data-retry-report onClick={refresh}>
            {t.retry}
          </Button>
        </Notice>
      ) : !report ? (
        <Notice kind="loading">{t.loading}</Notice>
      ) : !report.current.sessions && !report.previous.sessions ? (
        <Panel className="empty-section" data-report-empty>
          <ChartNoAxesCombined size={34} aria-hidden="true" />
          <h2>{t.empty}</h2>
          <p>{t.hint}</p>
          <a href="#workout" className="btn primary">
            {t.start}
            <ArrowRight size={18} />
          </a>
        </Panel>
      ) : (
        <>
          <AnalyticsView
            report={report}
            profile={profile!}
            onSource={(sessionId, revision, setId) =>
              open({ sessionId, revision, setId })
            }
          />
          <p className="report-note">
            {t.time} · {report.ruleVersion}
          </p>
        </>
      )}
      {filter && (
        <Filter
          profile={profile!}
          initial={dates}
          close={() => show(false)}
          apply={(range) => {
            setCustom(range);
            show(false);
          }}
        />
      )}
      {online && source && (
        <Evidence
          profile={profile!}
          source={source}
          close={() => open(null)}
          refresh={refresh}
          recheck={recheck}
        />
      )}
    </div>
  );
}
