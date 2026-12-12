"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, RefreshCw, LockKeyhole } from "lucide-react";
import {
  AccountError,
  getSocial,
  getShare,
  type SocialBook,
  type SocialCommand,
  type Profile,
} from "@enix/api-client";
import { socialText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import type { AccountState } from "../account/session";
import {
  authorizedPreview,
  issuedSecret,
  failureOf,
  type Snapshot,
  type Failure,
  type Intent,
} from "./socialModel";
import { ActionSheet } from "./ActionSheet";
import { ContactList, SharedPlan } from "./Views";
import "./social.css";

type Props = {
  state: AccountState;
  focusId: string | null;
  programId: string | null;
};
function Header({
  profile,
  preview,
  direct,
  refresh,
}: {
  profile: Profile;
  preview: boolean;
  direct: boolean;
  refresh?: () => void;
}) {
  const t = socialText[profile.locale];
  return (
    <header className="so-stack">
      <div className="so-between so-top">
        {direct ? (
          <a href="#friends" data-social-return>
            <ArrowLeft size={17} />
            {t.friends}
          </a>
        ) : (
          <a href="#profile" data-social-back>
            <ArrowLeft size={17} />
            {t.back}
          </a>
        )}
        <span>
          <LockKeyhole size={15} />
          {t.privacy}
        </span>
      </div>
      <div className="so-between">
        <h1 tabIndex={-1}>{preview ? t.preview : t.title}</h1>
        <Button
          variant="outline"
          aria-label={t.refresh}
          data-social-refresh
          disabled={!refresh}
          onClick={refresh}
        >
          <RefreshCw size={18} />
        </Button>
      </div>
    </header>
  );
}

function Online({ state, focusId, programId }: Props) {
  const { profile: account, recheck } = state;
  const profile = account!,
    { id, locale, theme } = profile,
    t = socialText[locale];
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, fail] = useState<Failure | null>(null);
  const [sheet, open] = useState<{ intent: Intent; revision: number } | null>(
    null,
  );
  const [secret, reveal] = useState<ReturnType<typeof issuedSecret>>(null);
  const [feedback, notify] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const autoOpen = useRef(!!programId);
  const writing = useRef(false);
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
      }
      void Promise.all([
        getSocial(id, signal),
        focusId ? getShare(id, focusId, signal) : null,
      ])
        .then(([book, plan]) => {
          if (signal.aborted) return;
          if (book.userId !== id || (plan && plan.userId !== id))
            return blocked("access");
          const preview =
            plan && focusId ? authorizedPreview(id, focusId, book, plan) : null;
          if (focusId && !preview) return blocked("missing");
          fail(null);
          setSnapshot({ book, preview });
          reveal((old) =>
            old && old.inviteId === book.invite?.id ? old : null,
          );
          if (programId && autoOpen.current) {
            autoOpen.current = false;
            if (!book.contacts.some((c) => c.status === "friends")) return;
            open({
              intent: { action: "share", programId },
              revision: book.revision,
            });
          }
        })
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
    [id, focusId, programId, blocked],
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
    const timer = window.setInterval(update, 20000);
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
    if (!snapshot) return;
    notify(null);
    open({
      intent:
        programId && intent.action === "share"
          ? { ...intent, programId }
          : intent,
      revision: snapshot.book.revision,
    });
  }
  function close() {
    open(null);
    if (programId && sheet?.intent.action === "share")
      window.location.replace("#friends");
  }
  function done(book: SocialBook, command: SocialCommand) {
    if (book.userId !== id) return blocked("access");
    if (command.action === "import") state.storage.device?.sync();
    open(null);
    const preview =
      focusId && snapshot?.preview
        ? authorizedPreview(id, focusId, book, snapshot.preview)
        : null;
    if (focusId && !preview) {
      blocked("missing");
      if (command.action === "revoke") window.location.replace("#friends");
      return;
    }
    setSnapshot({ book, preview });
    const once = issuedSecret(command, book);
    reveal(once);
    notify(command.action === "invite" && !once ? t.lost : t.updated);
    if (programId && command.action === "share")
      window.location.replace("#friends");
  }
  return (
    <>
      <Header
        profile={profile}
        preview={!!focusId}
        direct={!!focusId || !!programId}
        refresh={snapshot && !sheet && !secret ? () => reload() : undefined}
      />
      {failed ? (
        <div data-social-error>
          <Notice kind="error">
            {t.errors[failed]}
            <Button
              variant="outline"
              data-social-retry
              onClick={() => reload()}
            >
              {t.retry}
            </Button>
          </Notice>
        </div>
      ) : !snapshot ? (
        <div data-social-loading>
          <Notice kind="loading">{t.loading}</Notice>
        </div>
      ) : (
        <>
          {feedback && (
            <p role="status" className="so-feedback">
              {feedback}
            </p>
          )}
          {snapshot.preview ? (
            <SharedPlan
              preview={snapshot.preview}
              book={snapshot.book}
              {...{ profile, begin }}
            />
          ) : (
            <ContactList book={snapshot.book} {...{ profile, begin }} />
          )}
          {sheet && (
            <ActionSheet
              {...{ profile, close, onBusy, done, blocked }}
              reload={() => {
                autoOpen.current = !!programId;
                reload();
              }}
              book={snapshot.book}
              {...sheet}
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
              <div data-social-once className="so-stack so-form">
                <p>{t.onceNote}</p>
                <Field
                  data-social-token
                  label={t.code}
                  readOnly
                  autoComplete="off"
                  spellCheck={false}
                  value={secret.code}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                />
                <Button data-social-close onClick={() => reveal(null)}>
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

export function Friends(props: Props) {
  const { profile, offline, localOnly } = props.state;
  if (!profile) return null;
  return (
    <div data-social className="so-stack">
      {offline || localOnly ? (
        <>
          <Header
            profile={profile}
            preview={!!props.focusId}
            direct={!!props.focusId || !!props.programId}
          />
          <div data-social-offline>
            <Notice kind="offline">{socialText[profile.locale].offline}</Notice>
          </div>
        </>
      ) : (
        <Online
          key={[profile.id, props.focusId, props.programId].join(":")}
          {...props}
        />
      )}
    </div>
  );
}
