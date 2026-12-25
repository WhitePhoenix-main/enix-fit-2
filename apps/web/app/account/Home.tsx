import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  FileUp,
  Layers3,
  Play,
} from "lucide-react";
import {
  AccountError,
  type ProgramBook,
  type WorkoutCommand,
  type WorkoutSession,
} from "@enix/api-client";
import { homeText, programText, workoutText } from "@enix/i18n";
import { Button, Notice, Panel } from "@enix/ui";
import {
  asClock,
  command,
  elapsed,
  stats,
  startData,
  switchClock,
} from "../training/model";
import { historyRows } from "../training/historyModel";
import type { Journal } from "../training/useJournal";
import { PrimaryProgram } from "../programs/PrimaryProgram";
import { useProgramBook } from "../programs/useProgramBook";
import { calendarAt } from "./calendar";
import type { AccountState } from "./session";
import { chosenProgram } from "./homeModel";
import { HomeHelp } from "./HomeHelp";
import { DeviceAccess, WeekStrip, LatestWorkout } from "./HomeFacts";
import { TodayPlan } from "./TodayPlan";
import "./home.css";

type Props = { state: AccountState; journal: Journal };

function SessionClock({ session }: { session: WorkoutSession }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (session.status !== "active") return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session.status]);
  return (
    <span>
      <Clock3 size={15} />
      {asClock(elapsed(session, now))}
    </span>
  );
}

function FirstSteps({
  state,
  book,
}: {
  state: AccountState;
  book?: ProgramBook;
}) {
  const { locale } = state.profile!;
  const t = homeText[locale];
  return (
    <Panel className="home-paths">
      <h2>{t.options}</h2>
      <a href="#plans" data-home-programs>
        <Layers3 size={20} />
        {t.choose}
        <ChevronRight size={17} />
      </a>
      <a href="#data/import" data-home-import>
        <FileUp size={20} />
        {t.import}
        <ChevronRight size={17} />
      </a>
      {book && <PrimaryProgram state={state} book={book} compact />}
    </Panel>
  );
}

export function Home({ state, journal }: Props) {
  const {
    t,
    storage: { device, local },
    offline,
    recheck,
  } = state;
  const profile = state.profile!;
  const { locale, displayName, timeZone } = profile;
  const text = homeText[locale],
    work = workoutText[locale],
    plans = programText[locale];
  const { data, busy, error } = journal;
  const active = data?.active;
  const { query, book, library, now } = useProgramBook(
    state,
    active?.plan?.reference.programId,
    !!data && !active,
  );
  const { week, date } = calendarAt(now, locale, timeZone);
  const rows = useMemo(() => historyRows(data?.history ?? []), [data?.history]);
  const first = !rows.length;
  const program = book && data ? chosenProgram(book, data.history, now) : null;
  const blocked =
    busy || !!journal.failure || journal.blocked || (offline && !device);
  const noBook =
    !!query.error || !!(device && local?.phase !== "syncing" && !book);
  const loading = !active && !noBook && (!book || !library);
  const stale =
    !!program?.next &&
    (program.next.status === "started" ||
      !!data?.history.some(
        (s) => s.plan?.reference.slotId === program.next?.id,
      ));
  useEffect(() => {
    const cause = query.error;
    if (cause instanceof AccountError && [401, 403, 409].includes(cause.status))
      recheck();
  }, [query.error, recheck]);
  function reload() {
    if (device) device.sync();
    else void query.refetch();
    void journal.reload();
  }
  async function start(body: WorkoutCommand) {
    if (blocked) return;
    const result = await journal.send(body);
    if (location.hash !== "#home") return;
    if (result) location.hash = "workout";
    else window.scrollTo(0, 0);
  }
  const resume = active && active.status === "paused" && !blocked;
  const canPlan =
    !active &&
    !noBook &&
    !stale &&
    program?.next?.status === "pending" &&
    library &&
    book;
  const fresh = first && !active && !program && !noBook;
  return (
    <>
      <div className="account-title today-title">
        <div>
          <p>{date}</p>
          <h1 tabIndex={-1}>
            {t.hello}, {displayName}
          </h1>
        </div>
        <DeviceAccess state={state} />
      </div>
      {!data ? (
        error ? (
          <Notice kind="error">
            {work.failed}
            <Button onClick={() => void journal.reload()}>{t.retry}</Button>
          </Notice>
        ) : (
          <Notice kind="loading">{work.loading}</Notice>
        )
      ) : (
        <div
          className="home-board"
          data-home-state={
            active?.status ??
            (loading
              ? "loading"
              : canPlan
                ? "plan"
                : program && !program.next
                  ? "end"
                  : "free")
          }
        >
          {active ? (
            <section className="account-hero today-cover">
              <p className="kicker">
                {active.status === "paused" ? work.paused : work.active}
              </p>
              <h2 data-long={active.data.title.length > 32 || undefined}>
                {active.data.title}
              </h2>
              <div className="today-meta">
                <SessionClock session={active} />
                <span>
                  {work.done} · {stats(active.data).done} /{" "}
                  {stats(active.data).count}
                </span>
              </div>
              {resume ? (
                <Button
                  data-home-resume
                  disabled={busy}
                  onClick={() =>
                    void start(
                      command(profile, "resume", switchClock(active), active),
                    )
                  }
                >
                  {work.resume}
                  <ArrowRight size={18} />
                </Button>
              ) : (
                <a className="btn primary" data-home-resume href="#workout">
                  {active.status === "paused" ? text.see : work.open}
                  <ArrowRight size={18} />
                </a>
              )}
            </section>
          ) : loading ? (
            <Notice kind="loading">{plans.loading}</Notice>
          ) : canPlan ? (
            <TodayPlan
              key={program.id + program.next!.id}
              state={state}
              program={program}
              book={book}
              library={library}
              history={data.history}
              now={now}
              blocked={blocked}
              start={start}
            />
          ) : (
            <>
              {(noBook || stale) && (
                <div className="today-alert">
                  <Notice kind={offline ? "offline" : "error"}>
                    {stale
                      ? text.wait
                      : offline
                        ? text.noCache
                        : plans.unavailable}
                    <Button
                      variant="outline"
                      disabled={offline || busy}
                      onClick={reload}
                    >
                      {t.retry}
                    </Button>
                  </Notice>
                </div>
              )}
              <section className="account-hero today-cover">
                <p className="kicker">
                  {fresh
                    ? t.empty
                    : program && !program.next
                      ? text.cycle
                      : text.free}
                </p>
                <h2>{fresh ? t.first : work.free}</h2>
                {fresh && <p className="today-note">{text.newHint}</p>}
                <Button
                  data-home-start="free"
                  disabled={blocked}
                  onClick={() =>
                    void start(command(profile, "start", startData(work.free)))
                  }
                >
                  {busy ? work.pending : work.start}
                  <Play size={16} fill="currentColor" />
                </Button>
              </section>
              {!noBook && (first || (program && !program.next)) && (
                <FirstSteps state={state} book={book} />
              )}
            </>
          )}
          {!first && (
            <>
              <WeekStrip
                rows={rows}
                week={week}
                profile={profile}
                program={program}
              />
              <LatestWorkout rows={rows} profile={profile} active={!!active} />
            </>
          )}
          {first && canPlan && <FirstSteps state={state} />}
          {fresh && <HomeHelp profile={profile} />}
        </div>
      )}
    </>
  );
}
