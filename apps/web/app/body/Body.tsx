"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, LockKeyhole, RefreshCw, Ruler } from "lucide-react";
import {
  AccountError,
  getBody,
  type BodyBook,
  type BodyCommand,
  type Profile,
} from "@enix/api-client";
import { bodyText } from "@enix/i18n";
import { Button, Notice } from "@enix/ui";
import type { AccountState } from "../account/session";
import { todayInZone } from "../programs/schedule";
import { Photos } from "./Photos";
import { Measurements } from "./Measurements";
import { MeasurementSheet } from "./MeasurementSheet";
import { beginForm, failureOf, type FormState } from "./bodyModel";
import "./body.css";

type ViewProps = { profile: Profile; date: string };
function Header({
  profile,
  date,
  refresh,
  busy,
}: ViewProps & { refresh?: () => void; busy?: boolean }) {
  const t = bodyText[profile.locale];
  return (
    <header className="bm-head">
      <div className="bm-top">
        <a data-body-back href="#progress">
          <ArrowLeft size={17} />
          {t.back}
        </a>
        <span>
          <LockKeyhole size={15} />
          {t.private}
        </span>
      </div>
      <div className="bm-top">
        <div>
          <p>{date}</p>
          <h1 tabIndex={-1}>{t.title}</h1>
        </div>
        <Button
          variant="outline"
          aria-label={t.refresh}
          data-body-refresh
          disabled={busy || !refresh}
          onClick={refresh}
        >
          <RefreshCw size={18} />
        </Button>
      </div>
    </header>
  );
}

function Online({
  profile,
  date,
  recheck,
}: ViewProps & { recheck: () => void }) {
  const { id, locale: lang, timeZone } = profile,
    t = bodyText[lang];
  const [tab, select] = useState<"metrics" | "photos">("metrics");
  const [metric, change] = useState("weight");
  const [book, setBook] = useState<BodyBook | null>(null);
  const [failed, fail] = useState<"access" | "failed" | null>(null);
  const [sheet, open] = useState<FormState | null>(null);
  const [saved, confirm] = useState(false);
  const [busy, wait] = useState(false);
  const [today, setToday] = useState(() => todayInZone(timeZone));
  const current = useRef<AbortController | null>(null);
  const deny = useCallback(() => {
    current.current?.abort();
    setBook(null);
    open(null);
    wait(false);
    fail("access");
    recheck();
  }, [recheck]);
  const reload = useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setBook(null);
    open(null);
    confirm(false);
    fail(null);
    wait(false);
    void getBody(id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.userId !== id) {
          deny();
          return;
        }
        setBook(result);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (
          error instanceof AccountError &&
          failureOf(error.status, error.code) === "access"
        )
          deny();
        else fail("failed");
      });
  }, [id, deny]);
  useEffect(() => {
    reload();
    return () => current.current?.abort();
  }, [reload]);
  useEffect(() => {
    const update = () => setToday(todayInZone(timeZone));
    update();
    const clock = window.setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener("focus", update);
    };
  }, [timeZone]);
  function onBook(next: BodyBook) {
    if (next.userId !== id) return deny();
    setBook((previous) =>
      previous && previous.revision <= next.revision ? next : previous,
    );
  }
  function onSaved(next: BodyBook, cmd: BodyCommand) {
    if (next.userId !== id) return deny();
    if (cmd.action === "addMetric") {
      const key = next.metrics.find((m) => m.name === cmd.name)?.key;
      if (key) change(key);
    }
    onBook(next);
    open(null);
    confirm(true);
  }
  const loading = !book && !failed;
  return (
    <>
      <Header
        {...{ profile, date }}
        busy={loading || busy || !!sheet}
        refresh={reload}
      />
      {failed ? (
        <div data-body-error>
          <Notice kind="error">
            {failed === "access" ? t.errors.access : t.failed}
            <Button data-body-retry variant="outline" onClick={reload}>
              {t.retry}
            </Button>
          </Notice>
        </div>
      ) : !book ? (
        <div data-body-loading>
          <Notice kind="loading">{t.loading}</Notice>
        </div>
      ) : (
        <>
          <div className="bm-tabs" role="group" aria-label={t.sections}>
            {(["metrics", "photos"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                data-body-tab={key}
                disabled={busy || !!sheet}
                onClick={() => {
                  confirm(false);
                  select(key);
                }}
              >
                {key === "metrics" ? <Ruler size={17} /> : <Camera size={17} />}
                {t[key]}
              </button>
            ))}
          </div>
          {tab === "photos" ? (
            <Photos
              key={id + "/" + book.revision}
              {...{ profile, book, today, onBook, reload }}
              recheck={deny}
              onBusy={wait}
            />
          ) : (
            <>
              <Measurements
                {...{ profile, book, metric, saved }}
                change={(key) => {
                  confirm(false);
                  change(key);
                }}
                open={(action, entry) => {
                  confirm(false);
                  open(
                    beginForm(
                      action,
                      book,
                      profile,
                      metric,
                      todayInZone(timeZone),
                      entry,
                    ),
                  );
                }}
              />
              {sheet && (
                <MeasurementSheet
                  initial={sheet}
                  {...{ book, profile, onSaved, deny, reload }}
                  close={() => open(null)}
                />
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

export function Body({ state, date }: { state: AccountState; date: string }) {
  const { profile, offline, localOnly, recheck } = state;
  if (!profile) return null;
  return (
    <div data-body className="bm-stack">
      {offline || localOnly ? (
        <>
          <Header {...{ profile, date }} />
          <div data-body-offline>
            <Notice kind="offline">{bodyText[profile.locale].offline}</Notice>
          </div>
        </>
      ) : (
        <Online key={profile.id} {...{ profile, date, recheck }} />
      )}
    </div>
  );
}
