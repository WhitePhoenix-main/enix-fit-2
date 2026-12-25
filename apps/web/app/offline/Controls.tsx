import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Field, Panel, Sheet, Notice, Wordmark } from "@enix/ui";
import {
  Check,
  CloudCheck,
  CloudOff,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import { offlineText, type Locale } from "@enix/i18n";
import type { WorkoutSession } from "@enix/api-client";
import type { AccountState } from "../account/session";
import { SessionDetails } from "../training/History";
import { localStart } from "../training/historyModel";
import { canKeepFree, canReplace, type Collision } from "./queue";
import { canOpenOffline } from "./vault";
import "./offline.css";

type Props = { state: AccountState };
function PhraseForm({ state, setup = false }: Props & { setup?: boolean }) {
  const { prefs, storage } = state;
  const { problem, busy } = storage;
  const [mismatch, setMismatch] = useState(false);
  const t = offlineText[prefs.locale];
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const phrase = String(form.get("passphrase"));
    if (setup && phrase !== form.get("repeatPhrase")) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    e.currentTarget.reset();
    if (setup) void storage.enable(phrase);
    else void storage.unlock(phrase);
  }
  return (
    <form
      className="carbon-form"
      onSubmit={submit}
      inert={busy}
      aria-busy={busy}
    >
      <Field
        label={t.phrase}
        name="passphrase"
        type="password"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        minLength={15}
        maxLength={128}
        required
      />
      {setup && (
        <Field
          label={t.repeat}
          name="repeatPhrase"
          type="password"
          autoComplete="off"
          required
          minLength={15}
          maxLength={128}
        />
      )}
      {(problem || mismatch) && (
        <Notice kind="error">
          {mismatch ? t.mismatch : problem && t[problem]}
        </Notice>
      )}
      <Button
        data-create-vault={setup || undefined}
        data-unlock={!setup || undefined}
        type="submit"
        disabled={busy || (setup && state.offline)}
      >
        <LockKeyhole size={17} />
        {busy ? t.busy : setup ? t.create : t.unlock}
      </Button>
    </form>
  );
}
export function Unlock({ state }: Props) {
  const { prefs, storage, profile, offline } = state;
  const t = offlineText[prefs.locale];
  return (
    <main className="unlock-screen">
      <div className="wordmark">
        <Wordmark />
      </div>
      <Panel className="device-panel unlock-panel">
        <div className="vault-icon">
          <LockKeyhole size={25} />
        </div>
        <h1 tabIndex={-1}>{t.unlockTitle}</h1>
        <p>{t.unlockHint}</p>
        <PhraseForm state={state} />
        {profile && !offline ? (
          <Button
            variant="quiet"
            disabled={storage.busy}
            onClick={storage.skip}
          >
            {t.skip}
          </Button>
        ) : (
          <Button variant="quiet" onClick={state.retry} disabled={storage.busy}>
            {state.t.retry}
          </Button>
        )}
      </Panel>
    </main>
  );
}
export function DeviceSettings({ state }: Props) {
  const { storage, prefs, offline } = state;
  const { device, local, available, problem, busy } = storage;
  const t = offlineText[prefs.locale];
  const [setup, show] = useState(false);
  const [removing, confirm] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!state.deviceRoute) return;
    const frame = requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true });
      title.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [state.deviceRoute]);
  return (
    <Panel className="device-panel">
      <h2 ref={title} tabIndex={-1} data-device-heading>
        <ShieldCheck size={22} />
        {t.title}
      </h2>
      {device ? (
        <>
          <div className="device-ready" data-device-ready>
            <Check size={18} />
            {canOpenOffline(device.grant) ? t.ready : t.expired}
          </div>
          {canOpenOffline(device.grant) && (
            <p>
              {t.until}{" "}
              {new Date(device.grant.validUntil).toLocaleString(prefs.locale, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </p>
          )}
          <Button variant="outline" onClick={storage.lock} disabled={busy}>
            <LockKeyhole size={16} />
            {t.lock}
          </Button>
          {removing ? (
            <>
              <p>{t.removeWarning}</p>
              {!!local?.data.queue.length && (
                <Notice kind="error">{t.unsent}</Notice>
              )}
              {problem && <Notice kind="error">{t[problem]}</Notice>}
              <Button
                data-remove-confirm
                disabled={busy || offline}
                onClick={() => void storage.remove()}
              >
                {t.confirm}
              </Button>
              <Button
                variant="quiet"
                onClick={() => confirm(false)}
                disabled={busy}
              >
                {t.back}
              </Button>
            </>
          ) : (
            <Button
              variant="quiet"
              data-remove-offline
              onClick={() => confirm(true)}
              disabled={offline}
            >
              {t.remove}
            </Button>
          )}
        </>
      ) : available ? (
        <Button onClick={storage.lock}>{t.unlock}</Button>
      ) : setup ? (
        <div data-setup-offline>
          <p>{t.about}</p>
          <p>{t.caution}</p>
          <PhraseForm state={state} setup />
          <Button variant="quiet" onClick={() => show(false)} disabled={busy}>
            {t.back}
          </Button>
        </div>
      ) : (
        <>
          <p>{t.intro}</p>
          <Button
            variant="outline"
            data-enable-offline
            disabled={offline}
            onClick={() => show(true)}
          >
            <WifiOff size={17} />
            {t.enable}
          </Button>
        </>
      )}
    </Panel>
  );
}

function Version({
  session,
  locale,
  side,
}: {
  session: WorkoutSession | null;
  locale: Locale;
  side: "local" | "server";
}) {
  const t = offlineText[locale];
  const label = side === "local" ? t.local : t.remote;
  if (!session || session.status === "discarded")
    return (
      <div className="conflict-version" data-conflict-version={side}>
        <h3>{label}</h3>
        <p>{t.gone}</p>
      </div>
    );
  const time = localStart(new Date(session.startedAt), session.timeZone);
  return (
    <div className="conflict-version" data-conflict-version={side}>
      <h3>
        {label} · v{session.revision}
      </h3>
      <p>{session.data.title}</p>
      <p>
        {time.date} · {time.time} · {t[session.status]}
      </p>
      {!session.data.entries.length && <p>{t.noEntries}</p>}
      <SessionDetails session={session} locale={locale} view="conflict" />
    </div>
  );
}
export function SyncStatus({ state }: Props) {
  const {
    storage,
    offline,
    prefs: { locale, theme },
  } = state;
  const { device, local } = storage;
  type View = "compare" | "server" | "local" | "free";
  const [dialog, show] = useState<{ issue: Collision; view: View } | null>(
    null,
  );
  if (!device || !local) return null;
  const { issue, phase, data } = local;
  const view = dialog && dialog.issue === issue ? dialog.view : null;
  const change = (next: View | null) =>
    show(issue && next ? { issue, view: next } : null);
  const allowFree = !!issue && canKeepFree(data, issue);
  const pending = data.queue.length;
  const t = offlineText[locale];
  const expired = !canOpenOffline(device.grant);
  const problem = issue
    ? issue.code === "invalid"
      ? t.invalid
      : t.conflict
    : phase === "storage"
      ? t.storage
      : null;
  const label =
    problem ??
    (pending
      ? t.pending + " · " + pending
      : offline
        ? t.cached
        : phase === "waiting"
          ? t.waiting
          : phase === "syncing"
            ? t.sending
            : t.synced);
  const Icon = problem
    ? TriangleAlert
    : offline || pending
      ? CloudOff
      : phase === "syncing"
        ? LoaderCircle
        : CloudCheck;
  return (
    <>
      <div
        className="sync-status"
        data-sync={issue ? "conflict" : pending ? "queued" : phase}
        data-pending={pending}
        data-alert={!!problem || !!pending}
      >
        <div role="status">
          <Icon size={18} />
          <span>
            {label}
            {offline && <small>{t.offline}</small>}
            {!offline && pending > 0 && (
              <small>
                {phase === "syncing"
                  ? t.sending
                  : phase === "waiting"
                    ? t.waiting
                    : ""}
              </small>
            )}
          </span>
        </div>
        {issue ? (
          <Button variant="outline" onClick={() => change("compare")}>
            {t.compare}
          </Button>
        ) : !offline &&
          (pending > 0 || phase === "waiting" || phase === "storage") ? (
          <Button
            variant="quiet"
            disabled={phase === "syncing"}
            data-sync-retry
            onClick={device.sync}
          >
            <RefreshCw size={16} />
            {t.retry}
          </Button>
        ) : null}
      </div>
      {expired && <Notice kind="offline">{t.expired}</Notice>}
      {(offline || state.localOnly) &&
        (state.screen === "profile" || state.screen === "library") && (
          <Notice kind="offline">
            {t.readOnly}
            {!offline && (
              <Button variant="outline" onClick={state.retry}>
                {state.t.retry}
              </Button>
            )}
          </Notice>
        )}
      {issue && view && (
        <Sheet
          title={problem ?? t.conflict}
          theme={theme}
          locale={locale}
          label={t.back}
          onClose={() => change(null)}
        >
          <div className="work-sheet conflict-comparison">
            {view === "compare" ? (
              <>
                <Version side="local" session={issue.local} locale={locale} />
                {allowFree ? (
                  <>
                    <p>
                      {issue.code === "adjustment_changed"
                        ? t.adjustmentRejected
                        : t.planRejected}
                    </p>
                    <Button data-keep-free onClick={() => change("free")}>
                      {t.chooseFree}
                    </Button>
                  </>
                ) : (
                  <Version
                    side="server"
                    session={issue.remote}
                    locale={locale}
                  />
                )}
                {canReplace(issue) && (
                  <Button data-keep-local onClick={() => change("local")}>
                    {t.chooseLocal}
                  </Button>
                )}
                <Button
                  variant="outline"
                  data-keep-remote
                  onClick={() => change("server")}
                >
                  {allowFree ? t.dropWorkout : t.chooseRemote}
                </Button>
              </>
            ) : (
              <>
                {view === "free" ? (
                  <p data-free-warning>{t.freeWarning}</p>
                ) : (
                  <p>{view === "local" ? t.replaceRemote : t.replaceLocal}</p>
                )}
                <Button
                  data-confirm-version
                  onClick={() => {
                    void device.choose(issue, view);
                    change(null);
                  }}
                >
                  {t.apply}
                </Button>
                <Button variant="quiet" onClick={() => change("compare")}>
                  {t.back}
                </Button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
