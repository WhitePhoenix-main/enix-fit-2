"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowLeft, RefreshCw, LockKeyhole } from "lucide-react";
import {
  AccountError,
  getCoaching,
  getCoachRoom,
  type CoachBook,
  type CoachCommand,
  type CoachLink,
  type Profile,
} from "@enix/api-client";
import { coachText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import type { AccountState } from "../account/session";
import {
  allowedRoom,
  scopedBook,
  authorize,
  once,
  failureOf,
  type Snapshot,
  type Failure,
  type Side,
  type Intent,
} from "./coachModel";
import { Confirm, type Form } from "./Confirm";
import { Book } from "./Book";
import { Room } from "./Room";
import "./coach.css";

type Props = { state: AccountState; profile: Profile };
type HeaderProps = {
  profile: Profile;
  side: Side;
  back?: () => void;
  refresh?: () => void;
};

function Header({ profile, side, back, refresh }: HeaderProps) {
  const t = coachText[profile.locale];
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <header className="cw-stack">
      <div className="cw-between cw-top">
        {back ? (
          <button
            type="button"
            className="cw-link"
            data-coach-return
            onClick={back}
          >
            <ArrowLeft size={17} />
            {t.list}
          </button>
        ) : (
          <a href="#profile" data-coach-back className="cw-link">
            <ArrowLeft size={17} />
            {t.back}
          </a>
        )}
        <span>
          <LockKeyhole size={15} />
          {t.private}
        </span>
      </div>
      <div className="cw-heading">
        <h1 ref={title} tabIndex={-1}>
          {back ? (side === "trainer" ? t.asClient : t.asCoach) : t.title}
        </h1>
        <Button
          variant="outline"
          aria-label={t.refresh}
          data-coach-refresh
          disabled={!refresh}
          onClick={refresh}
        >
          <RefreshCw size={18} />
        </Button>
      </div>
    </header>
  );
}
type Session = Props & {
  linkId: string | null;
  visit: (link: CoachLink | null) => void;
  side: Side;
  setSide: (side: Side) => void;
};
function Online({ state, profile, linkId, visit, side, setSide }: Session) {
  const { id, locale, theme } = profile,
    t = coachText[locale],
    { recheck } = state;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, fail] = useState<Failure | null>(null);
  const [sheet, open] = useState<Form | null>(null);
  const [secret, reveal] = useState<ReturnType<typeof once>>(null);
  const [message, notify] = useState<string | null>(null);
  const [focusWorkout, focus] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const trainer = profile.entitlements?.trainer === true;
  useEffect(() => {
    if (failed === "tier") state.retry();
  }, [failed]);
  const blocked = useCallback(
    (reason: Failure) => {
      current.current?.abort();
      current.current = null;
      setSnapshot(null);
      reveal(null);
      open(null);
      notify(null);
      fail(reason);
      if (reason === "access") recheck();
    },
    [recheck],
  );
  const reload = useCallback(
    (silent = false) => {
      if (writing.current || (silent && current.current)) return;
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      const { signal } = controller;
      if (!silent) {
        fail(null);
        setSnapshot(null);
        reveal(null);
        open(null);
        notify(null);
        focus(null);
      }
      async function read(retry: boolean) {
        const [raw, result] = await Promise.all([
          getCoaching(id, signal),
          linkId ? getCoachRoom(id, linkId, signal) : null,
        ]);
        if (signal.aborted) return;
        if (result?.link.asCoach && !trainer) return blocked("tier");
        const book = scopedBook(raw, trainer);
        const reason = authorize(id, linkId, book, result);
        if (reason === "stale" && retry) return await read(false);
        if (reason) return blocked(reason);
        const room = result ? allowedRoom(result) : null;
        fail(null);
        setSnapshot({ book, room });
        reveal((old) => (old && old.id === book.invite?.id ? old : null));
        open((old) => {
          if (old?.intent.action !== "comment") return old;
          const { workoutId } = old.intent;
          return room?.link.feedback &&
            room.workouts.some((w) => w.id === workoutId)
            ? old
            : null;
        });
      }
      void read(true)
        .catch((e: unknown) => {
          if (!signal.aborted)
            blocked(
              e instanceof AccountError
                ? failureOf(e.status, e.code)
                : "failed",
            );
        })
        .finally(() => {
          if (current.current === controller) current.current = null;
        });
    },
    [id, linkId, blocked, trainer],
  );
  useEffect(() => {
    reload();
    return () => current.current?.abort();
  }, [reload]);
  const ready = !!snapshot;
  useEffect(() => {
    if (!ready) return;
    const update = () => {
      if (!document.hidden) reload(true);
    };
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    const timer = window.setInterval(update, 15000);
    return () => {
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
      window.clearInterval(timer);
    };
  }, [reload, ready]);
  function onBusy(start: boolean) {
    writing.current = start;
    if (start) {
      current.current?.abort();
      current.current = null;
    }
  }
  function begin(intent: Intent) {
    if (!snapshot || sheet) return;
    notify(null);
    open({ intent, revision: snapshot.book.revision });
  }
  function done(book: CoachBook, request: CoachCommand) {
    writing.current = false;
    if (book.userId !== id) return blocked("access");
    if (request.action === "take" || request.action === "approve")
      state.storage.device?.sync();
    open(null);
    if (linkId) {
      if (request.action === "revoke") return visit(null);
      if (!book.links.some((l) => l.id === linkId && l.status === "active"))
        return blocked("missing");
      reload();
      if (request.action === "comment") focus(request.workoutId);
      return;
    }
    setSnapshot({ book: scopedBook(book, trainer), room: null });
    const secret = once(request, book);
    reveal(secret);
    notify(request.action === "invite" && !secret ? t.lost : t.updated);
  }
  return (
    <>
      <Header
        {...{ profile, side }}
        back={linkId ? () => visit(null) : undefined}
        refresh={snapshot && !sheet && !secret ? () => reload() : undefined}
      />
      {failed ? (
        <div
          data-coach-error
          data-tier-denied={failed === "tier" ? "" : undefined}
        >
          <Notice kind="error">
            {failed === "missing" && !linkId ? t.unavailable : t.errors[failed]}
            {failed === "tier" && (
              <a href="#subscription" className="cw-link">
                {t.subscription}
              </a>
            )}
            <Button variant="outline" data-coach-retry onClick={() => reload()}>
              {t.retry}
            </Button>
          </Notice>
        </div>
      ) : !snapshot ? (
        <div data-coach-loading>
          <Notice kind="loading">{t.loading}</Notice>
        </div>
      ) : (
        <>
          {message && (
            <p role="status" className="cw-accent">
              {message}
            </p>
          )}
          {sheet && (
            <Confirm
              {...{ profile, onBusy, done, blocked }}
              reload={() => reload()}
              close={() => open(null)}
              {...snapshot}
              {...sheet}
            />
          )}
          {snapshot.room ? (
            <Room
              room={snapshot.room}
              {...{ profile, begin, focusWorkout, reload }}
            />
          ) : (
            <Book
              book={snapshot.book}
              {...{ profile, side, setSide, visit, begin }}
              locked={!!sheet}
            />
          )}
          {secret && (
            <Sheet
              title={t.once}
              locale={locale}
              theme={theme}
              label={t.close}
              onClose={() => reveal(null)}
            >
              <div data-coach-once className="cw-stack cw-form">
                <p>{t.onceNote}</p>
                <Field
                  data-coach-token
                  label={t.code}
                  readOnly
                  autoComplete="off"
                  spellCheck={false}
                  value={secret.code}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                />
                <Button data-coach-close onClick={() => reveal(null)}>
                  {t.close}
                </Button>
              </div>
            </Sheet>
          )}
        </>
      )}
    </>
  );
}
function Workspace({ state, profile }: Props) {
  const [side, setSide] = useState<Side>(
    profile.entitlements?.trainer ? "trainer" : "client",
  );
  const [linkId, select] = useState<string | null>(null);
  function visit(link: CoachLink | null) {
    if (link) setSide(link.asCoach ? "trainer" : "client");
    select(link?.id ?? null);
  }
  return (
    <div data-coach className="cw-stack">
      {state.offline || state.localOnly ? (
        <>
          <Header
            {...{ profile, side }}
            back={linkId ? () => visit(null) : undefined}
          />
          <div data-coach-offline>
            <Notice kind="offline">{coachText[profile.locale].offline}</Notice>
          </div>
        </>
      ) : (
        <Online
          key={linkId ?? "book"}
          {...{ state, profile, side, setSide, linkId, visit }}
        />
      )}
    </div>
  );
}
export function Coach({ state }: { state: AccountState }) {
  return state.profile ? (
    <Workspace
      key={state.profile.id + "/" + !!state.profile.entitlements?.trainer}
      profile={state.profile}
      state={state}
    />
  ) : null;
}
