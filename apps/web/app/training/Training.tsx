import { useEffect, useState } from "react";
import { Button, Notice, Panel } from "@enix/ui";
import { accountText, libraryText, workoutText } from "@enix/i18n";
import { ArrowRight, LibraryBig, Play } from "lucide-react";
import type { WorkoutSession } from "@enix/api-client";
import type { AccountState } from "../account/session";
import { Summary } from "./Summary";
import { command, startData } from "./model";
import type { Journal } from "./useJournal";
import { History } from "./History";
import { Active } from "./Active";
import "./training.css";

type Props = {
  state: AccountState;
  offline: boolean;
  date: string;
  journal: Journal;
};

export function Training({ state, offline, date, journal }: Props) {
  const profile = state.profile!;
  const { data, busy, failure, error } = journal;
  const { locale, theme, timeZone } = profile;
  const t = workoutText[locale];
  const account = accountText[locale];
  const [editing, edit] = useState<string | null>(null);
  const summary = data?.history.find((s) => s.id === journal.summaryId);
  const current = data?.active ?? data?.history.find((s) => s.id === editing);
  const blocked = busy || offline || !!failure || journal.blocked;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [current?.id]);
  async function start(source?: WorkoutSession) {
    if (blocked || data?.active) return;
    await journal.send(
      command(
        profile,
        "start",
        startData(source?.data.title ?? t.free, source),
        undefined,
        source,
      ),
    );
  }
  const exercises = (
    <a className="btn outlined library-shortcut" href="#library">
      <LibraryBig size={18} />
      {libraryText[locale].open}
    </a>
  );
  return (
    <div className="training-screen">
      <div className="account-title training-head">
        <div>
          <p>{current?.status === "completed" ? t.revise : date}</p>
          <h1 tabIndex={-1}>{current?.data.title ?? account.workout}</h1>
        </div>
        {!current && exercises}
      </div>
      {failure && (
        <Notice kind="error">
          {t[failure.kind]}
          {(failure.kind === "saveError" || failure.kind === "localError") && (
            <Button
              disabled={busy || offline}
              onClick={() => void journal.retry()}
            >
              {failure.kind === "localError" ? t.retryLocal : t.retry}
            </Button>
          )}
          {failure.kind !== "localError" && (
            <Button
              disabled={busy || offline}
              variant="outline"
              onClick={() => void journal.reload()}
            >
              {journal.protected ? t.closeFailure : t.refresh}
            </Button>
          )}
        </Notice>
      )}
      {!data ? (
        error ? (
          <Notice kind="error">
            {t.failed}
            <Button onClick={() => void journal.reload()}>{t.again}</Button>
          </Notice>
        ) : (
          <Notice kind="loading">{t.loading}</Notice>
        )
      ) : current ? (
        <Active
          key={current.id}
          session={current}
          profile={profile}
          busy={busy}
          hasSyncStatus={journal.protected}
          blocked={blocked}
          history={data.history}
          onClose={() => edit(null)}
          send={journal.send}
        />
      ) : (
        <>
          <section className="training-intro">
            <span className="kicker">{t.free}</span>
            <h2>{t.begin}</h2>
            <p>{t.lead}</p>
            <Button disabled={blocked} onClick={() => void start()} data-start>
              <Play size={18} fill="currentColor" />
              {busy ? t.pending : t.start}
            </Button>
          </section>
          {data.history.length > 0 ? (
            <History
              locale={locale}
              theme={theme}
              timeZone={timeZone}
              history={data.history}
              active={!!data.active}
              busy={blocked}
              onRepeat={(s) => void start(s)}
              onEdit={(s) => edit(s.id)}
              onSummary={journal.showSummary}
            />
          ) : (
            <Panel className="training-intro-history">
              <h2>{t.history}</h2>
              <p>{account.after}</p>
              <a
                href={
                  "/demo?concept=carbon&screen=workout&theme=" +
                  theme +
                  "&lang=" +
                  locale +
                  "&unit=" +
                  profile.unit
                }
              >
                {account.openDemo}
                <ArrowRight size={17} />
              </a>
            </Panel>
          )}
        </>
      )}
      {summary && !current && (
        <Summary
          key={summary.id}
          session={summary}
          journal={journal}
          state={state}
          close={() => journal.showSummary(null)}
        />
      )}
    </div>
  );
}
