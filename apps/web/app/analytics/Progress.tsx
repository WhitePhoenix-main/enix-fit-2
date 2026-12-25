"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarRange,
  ChartNoAxesCombined,
  Check,
  RefreshCw,
  Ruler,
} from "lucide-react";
import {
  AccountError,
  isFeatureRequired,
  getAnalytics,
  type Profile,
} from "@enix/api-client";
import { billingText, libraryText, reportText } from "@enix/i18n";
import { Button, Field, Notice, Panel, Sheet } from "@enix/ui";
import type { AccountState } from "../account/session";
import {
  SessionEvidence,
  type SessionSource,
} from "../training/SessionEvidence";
import { todayInZone } from "../programs/schedule";
import {
  AnalyticsView,
  resolveSelection,
  type AnalysisSelection,
} from "./AnalyticsView";
import { Subscription } from "../billing/Subscription";
import { PeriodResult } from "./PeriodResult";
import {
  datePair,
  periods,
  preset,
  rangeState,
  singlePeriod,
  type Ranges,
} from "./ranges";
import "./progress.css";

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
    info = rangeState(value, !!profile.entitlements?.pro);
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
        {profile.entitlements?.pro && (
          <fieldset>
            <legend>{t.compare}</legend>
            <div>
              {control("compareFrom", t.from)}
              {control("compareTo", t.to)}
            </div>
          </fieldset>
        )}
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

type ProgressProps = { state: AccountState; date: string };
type ReportView = {
  length: number;
  dates: Ranges;
  custom: boolean;
  selection: AnalysisSelection;
  scroll: number;
};

// Only the two neighbouring screens share this state. Account / zone changes,
// leaving the flow, locking the device and sign-out all unmount the boundary.
// Store the view, never the API response or a user's settings in the URL.
export function Progress(props: ProgressProps) {
  const [back, remember] = useState<ReportView | null>(null);
  if (props.state.screen === "subscription")
    return <Subscription state={props.state} fromReport={!!back} />;
  return <Report {...props} back={back} remember={remember} />;
}

function Report({
  state,
  date,
  back,
  remember,
}: ProgressProps & {
  back: ReportView | null;
  remember: (view: ReportView) => void;
}) {
  const {
    profile,
    offline,
    storage: { local },
    recheck,
  } = state;
  const { id, locale, timeZone } = profile!;
  const t = reportText[locale];
  const [today, setToday] = useState(() => todayInZone(timeZone));
  const [length, select] = useState<number>(back?.length ?? 28);
  const [custom, setCustom] = useState<Ranges | null>(() =>
    back && (back.custom || back.dates.to !== today) ? back.dates : null,
  );
  const picker = useState<AnalysisSelection>(
    back?.selection ?? { tab: "overview" },
  );
  const [selection, selectView] = picker;
  const restore = useRef(back);
  const screen = useRef<HTMLDivElement>(null);
  const [filter, show] = useState(false);
  const [source, open] = useState<SessionSource | null>(null);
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
  const comparison = !!profile!.entitlements?.pro;
  const params = comparison ? dates : { from: dates.from, to: dates.to };
  const info = rangeState(dates, comparison);
  const refreshProfile = state.refreshProfile;
  const pending = !!(
    local?.data.queue.length ||
    local?.issue ||
    local?.phase === "syncing"
  );
  const online = !offline && !pending && !state.localOnly;
  const query = useQuery({
    queryKey: ["analytics", id, params],
    queryFn: ({ signal }) => getAnalytics(id, params, signal),
    enabled: online,
    retry: false,
    gcTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    networkMode: "always",
  });
  const report = query.data?.userId === id ? query.data : undefined;
  useEffect(() => {
    if (isFeatureRequired(query.error)) {
      void refreshProfile();
      return;
    }
    if (
      query.error instanceof AccountError &&
      [401, 403, 409].includes(query.error.status)
    )
      recheck();
  }, [query.error, recheck, refreshProfile]);
  useEffect(() => {
    const view = restore.current;
    if (!view || !online || query.isFetching || !report || query.error) return;
    const frame = requestAnimationFrame(() => {
      restore.current = null;
      const node = screen.current;
      if (!node || !node.isConnected) return;
      const focus = document.activeElement;
      if (
        focus &&
        focus !== document.body &&
        !node.querySelector("h1")?.isSameNode(focus)
      )
        return;
      window.scrollTo({ top: view.scroll, behavior: "instant" });
      const control =
        node.querySelector<HTMLElement>("[data-tier-comparison]") ??
        node.querySelector<HTMLElement>(
          "[data-analytics-tab][aria-pressed=true],[data-custom-period]",
        );
      control?.focus({ preventScroll: true });
      if (control) {
        const bounds = control.getBoundingClientRect();
        if (bounds.top < 0 || bounds.bottom > innerHeight - 72)
          control.scrollIntoView({ block: "center", behavior: "instant" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [online, report, query.error, query.isFetching]);

  // A different report opens on its overview. Returning from the tier
  // screen, including after an upgrade, restores the existing report instead.
  function changeDates(next: Ranges | null, days: number) {
    const range = next ?? preset(today, days);
    if (
      range.from !== dates.from ||
      range.to !== dates.to ||
      (comparison &&
        (range.compareFrom !== dates.compareFrom ||
          range.compareTo !== dates.compareTo))
    ) {
      restore.current = null;
      selectView({ tab: "overview" });
    }
    select(days);
    setCustom(next);
  }
  function refresh() {
    open(null);
    void query.refetch();
  }
  return (
    <div className="progress-screen" ref={screen}>
      <header className="account-title report-heading">
        <div>
          <p>{date}</p>
          <h1 tabIndex={-1}>{t.title}</h1>
        </div>
        <div className="report-actions">
          <a href="#body" className="btn outlined" data-open-body>
            <Ruler size={18} />
            {t.body}
          </a>
          <Button
            variant="outline"
            aria-label={t.retry}
            disabled={!online || query.isFetching}
            data-report-refresh
            onClick={refresh}
          >
            <RefreshCw size={18} />
          </Button>
        </div>
      </header>
      {online &&
        !query.error &&
        report &&
        !!(report.current.sessions || report.previous?.sessions) && (
          <PeriodResult period={report.current} lang={locale} />
        )}
      <div className="report-periods">
        <div className="report-presets" role="group" aria-label={t.period}>
          {periods.map((days, i) => (
            <button
              type="button"
              key={days}
              data-period={days}
              aria-pressed={custom === null && length === days}
              onClick={() => changeDates(null, days)}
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
          {comparison ? (
            <div>
              <span>{t.compare}</span>
              <b data-compare-range>
                {datePair(locale, dates.compareFrom, dates.compareTo)}
              </b>
            </div>
          ) : (
            <a
              className="report-upgrade"
              href="#subscription"
              data-tier-comparison
              onClick={(event) => {
                if (
                  event.button ||
                  event.metaKey ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.shiftKey
                )
                  return;
                const current = report && resolveSelection(report, selection);
                remember({
                  length,
                  dates,
                  custom: custom !== null,
                  scroll: window.scrollY,
                  selection: current
                    ? {
                        tab: selection.tab,
                        exercise: current.selectedKey,
                        metric: current.metric,
                      }
                    : selection,
                });
              }}
            >
              {billingText[locale].compare}
              <ArrowRight size={16} />
            </a>
          )}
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
          {isFeatureRequired(query.error)
            ? billingText[locale].changed
            : t.failed}
          <Button data-retry-report onClick={refresh}>
            {t.retry}
          </Button>
        </Notice>
      ) : !report ? (
        <Notice kind="loading">{t.loading}</Notice>
      ) : !report.current.sessions && !report.previous?.sessions ? (
        <Panel className="empty-section" data-report-empty>
          <ChartNoAxesCombined size={34} aria-hidden="true" />
          <h2>{comparison ? t.empty : billingText[locale].empty}</h2>
          <p>{t.hint}</p>
          <a href="#workout" className="btn primary">
            {t.start}
            <ArrowRight size={18} />
          </a>
        </Panel>
      ) : (
        <>
          <AnalyticsView
            picker={picker}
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
            changeDates(comparison ? range : singlePeriod(range), length);
            show(false);
          }}
        />
      )}
      {online && source && (
        <SessionEvidence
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
