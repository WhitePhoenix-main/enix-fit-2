"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Archive,
  ArrowLeft,
  Download,
  FileUp,
  LockKeyhole,
  Trash2,
} from "lucide-react";
import {
  AccountError,
  downloadArchive,
  getProfile,
  type Profile,
} from "@enix/api-client";
import { transferText } from "@enix/i18n";
import { Button, Field, Notice, Panel, Sheet } from "@enix/ui";
import type { AccountState } from "../account/session";
import { failureOf, type Problem } from "./transferModel";
import { Importer } from "./Importer";
import "./transfer.css";

type Props = { state: AccountState; onDelete: () => void };
type Session = Props & { profile: Profile };
type Access = { profile: Profile; deny: () => void };

function Header({ profile, back }: { profile: Profile; back?: () => void }) {
  const t = transferText[profile.locale];
  const title = useRef<HTMLHeadingElement>(null);
  const importing = !!back;
  useLayoutEffect(() => {
    title.current?.focus();
  }, [importing]);
  return (
    <header className="tf-stack">
      <div className="tf-top">
        {back ? (
          <button
            type="button"
            className="tf-link"
            data-transfer-return
            onClick={back}
          >
            <ArrowLeft size={17} />
            {t.list}
          </button>
        ) : (
          <a href="#profile" data-transfer-back className="tf-link">
            <ArrowLeft size={17} />
            {t.back}
          </a>
        )}
        <span>
          <LockKeyhole size={15} />
          {t.private}
        </span>
      </div>
      <h1 ref={title} tabIndex={-1}>
        {back ? t.import : t.title}
      </h1>
    </header>
  );
}

function ExportSheet({
  profile,
  storage,
  close,
  deny,
}: Access & { storage: AccountState["storage"]; close: () => void }) {
  const { id, locale, theme } = profile,
    t = transferText[locale];
  const [busy, wait] = useState(false);
  const [problem, fail] = useState<Problem | null>(null);
  const [downloaded, done] = useState(false);
  const current = useRef<AbortController | null>(null);
  const url = useRef<string | null>(null);
  const { local, device } = storage;
  const pending = !!local?.data.queue.length || !!local?.issue;
  function release() {
    if (url.current) {
      URL.revokeObjectURL(url.current);
      url.current = null;
    }
  }
  useEffect(
    () => () => {
      current.current?.abort();
      release();
    },
    [],
  );
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (current.current || downloaded) return;
    const input = event.currentTarget.elements.namedItem("password");
    if (!(input instanceof HTMLInputElement) || !input.value)
      return fail("password");
    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    wait(true);
    fail(null);
    try {
      const archive = downloadArchive(id, input.value, signal);
      input.value = "";
      const blob = await archive;
      if (signal.aborted) return;
      // Recheck the active account before releasing an archive after a long download.
      const actor = await getProfile(signal);
      if (signal.aborted) return;
      if (actor?.id !== id) return deny();
      const anchor = document.createElement("a");
      url.current = URL.createObjectURL(blob);
      anchor.href = url.current;
      anchor.download = "enix-fit.zip";
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(release, 1000);
      }
      done(true);
    } catch (e: unknown) {
      if (signal.aborted) return;
      const reason =
        e instanceof AccountError
          ? failureOf("export", e.status, e.code)
          : "archive";
      if (reason === "access") return deny();
      fail(reason);
    } finally {
      if (!signal.aborted) {
        current.current = null;
        wait(false);
      }
    }
  }
  return (
    <Sheet
      title={t.export}
      locale={locale}
      theme={theme}
      label={t.close}
      onClose={close}
      busy={busy}
    >
      <form
        className="tf-stack tf-export"
        data-transfer-export
        noValidate
        onSubmit={download}
      >
        {downloaded ? (
          <p role="status" data-transfer-downloaded>
            {t.downloaded}
          </p>
        ) : (
          <>
            <p>{t.archive}</p>
            <p className="tf-sub">{t.archiveLimit}</p>
            <p className="tf-sub">{t.sync}</p>
            {pending && device && (
              <div className="tf-stack tf-callout">
                <p>{t.queue}</p>
                <Button
                  variant="outline"
                  disabled={busy || local?.phase === "syncing"}
                  onClick={() => device.sync()}
                >
                  {local?.phase === "syncing" ? t.syncing : t.syncNow}
                </Button>
              </div>
            )}
            <strong className="tf-callout">{t.sensitive}</strong>
            <Field
              type="password"
              label={t.password}
              autoComplete="current-password"
              name="password"
              data-transfer-password
              disabled={busy}
              required
              aria-invalid={problem === "password"}
              onChange={() => fail(null)}
            />
            {problem && (
              <div data-transfer-export-error>
                <Notice kind="error">{t.errors[problem]}</Notice>
              </div>
            )}
            {busy && (
              <p role="status" data-transfer-busy>
                {t.creating}
              </p>
            )}
          </>
        )}
        <div className="tf-actions">
          <Button
            data-transfer-cancel
            variant="outline"
            onClick={close}
            disabled={busy}
          >
            {downloaded ? t.close : t.cancel}
          </Button>
          {!downloaded && (
            <Button data-transfer-download type="submit" disabled={busy}>
              <Download size={17} />
              {t.download}
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
function Online({ state, profile, onDelete }: Session) {
  const t = transferText[profile.locale],
    { storage, recheck } = state;
  const [view, setView] = useState<"home" | "import" | "export" | "denied">(
    state.importRoute ? "import" : "home",
  );
  const deny = useCallback(() => {
    setView("denied");
    recheck();
  }, [recheck]);
  const close = () => {
    if (state.importRoute) location.hash = "data";
    else setView("home");
  };
  useEffect(() => {
    if (view !== "export" && view !== "import") return;
    const controller = new AbortController();
    const { signal } = controller;
    let active = false;
    async function check() {
      if (document.hidden || active) return;
      active = true;
      try {
        const actor = await getProfile(signal);
        if (!signal.aborted && actor?.id !== profile.id) deny();
      } catch (e: unknown) {
        if (
          !signal.aborted &&
          e instanceof AccountError &&
          failureOf("load", e.status, e.code) === "access"
        )
          deny();
      } finally {
        active = false;
      }
    }
    const timer = window.setInterval(check, 30000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      controller.abort();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [view, profile.id, deny]);
  return (
    <>
      <Header profile={profile} back={view === "import" ? close : undefined} />
      {view === "denied" ? (
        <div data-transfer-error>
          <Notice kind="error">{t.errors.access}</Notice>
        </div>
      ) : view === "import" ? (
        <Importer {...{ profile, deny }} sync={() => storage.device?.sync()} />
      ) : (
        <>
          <div className="tf-grid">
            <Panel className="tf-stack">
              <h2>
                <FileUp size={20} />
                {t.import}
              </h2>
              <p className="tf-sub">{t.importNote}</p>
              <Button
                data-transfer-open-import
                onClick={() => setView("import")}
              >
                {t.openImport}
              </Button>
            </Panel>
            <Panel className="tf-stack">
              <h2>
                <Archive size={20} />
                {t.export}
              </h2>
              <p className="tf-sub">{t.exportNote}</p>
              <Button
                variant="outline"
                data-transfer-open-export
                onClick={() => setView("export")}
              >
                {t.openExport}
              </Button>
            </Panel>
          </div>
          <Panel className="tf-stack tf-delete">
            <h2>
              <Trash2 size={19} />
              {t.delete}
            </h2>
            <div className="tf-notes">
              <p>{t.deleteNote}</p>
              <p className="tf-sub">{t.deleteLimit}</p>
            </div>
            <div className="tf-actions">
              <Button variant="outline" data-open-delete onClick={onDelete}>
                {t.openDelete}
              </Button>
            </div>
          </Panel>
          {view === "export" && (
            <ExportSheet {...{ profile, storage, close, deny }} />
          )}
        </>
      )}
    </>
  );
}
export function Transfer(props: Props) {
  const { profile, offline, localOnly } = props.state;
  if (!profile) return null;
  return (
    <div data-transfer className="tf-stack">
      {offline || localOnly ? (
        <>
          <Header profile={profile} />
          <div data-transfer-offline>
            <Notice kind="offline">
              {transferText[profile.locale].offline}
            </Notice>
          </div>
        </>
      ) : (
        <Online
          key={profile.id + String(props.state.importRoute)}
          profile={profile}
          {...props}
        />
      )}
    </div>
  );
}
