import { useEffect, useState } from "react";
import { Button, Notice, Panel, Sheet } from "@enix/ui";
import { accountText, libraryText, workoutText } from "@enix/i18n";
import { ArrowRight, LibraryBig, Play } from "lucide-react";
import type { Profile, WorkoutSession } from "@enix/api-client";
import { command, startData, stats } from "./model";
import type { Journal } from "./useJournal";
import { History } from "./History";
import { Active } from "./Active";
import "./training.css";

type Props = {
  profile: Profile;
  offline: boolean;
  date: string;
  journal: Journal;
};

export function Training({ profile, offline, date, journal }: Props) {
  const { data, busy, failure, error } = journal;
  const { locale, theme, timeZone } = profile;
  const t = workoutText[locale];
  const account = accountText[locale];
  const [editing, edit] = useState<string | null>(null);
  const [summary, summarize] = useState<WorkoutSession | null>(null);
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
              {t.retry}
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
          queued={journal.queued}
          blocked={blocked}
          history={data.history}
          onClose={() => edit(null)}
          send={async (body) => {
            const result = await journal.send(body);
            if (result?.status === "completed" && body.action === "finish")
              summarize(result);
            return result;
          }}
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
      {summary && (
        <Sheet
          title={t.finished}
          theme={theme}
          locale={locale}
          label={libraryText[locale].close}
          onClose={() => summarize(null)}
        >
          <div className="work-sheet">
            <h3>{summary.data.title}</h3>
            <p>
              {t.done} · {stats(summary.data).done}
            </p>
            <p>
              {t.skipped} · {stats(summary.data).left}
            </p>
            <Button onClick={() => summarize(null)}>{t.closeEdit}</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
