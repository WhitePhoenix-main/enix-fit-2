import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { CalendarClock, ShieldCheck } from "lucide-react";
import { AccountError, scheduleDeletion } from "@enix/api-client";
import { deletionText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import { Transfer } from "../transfer/Transfer";
import type { AccountState } from "./session";
import "./deletion.css";

type Props = { state: AccountState };
export function DataPage({ state }: Props) {
  const [deleting, open] = useState(false);
  useEffect(() => {
    if (state.offline || state.localOnly) open(false);
  }, [state.offline, state.localOnly]);
  return (
    <>
      <Transfer state={state} onDelete={() => open(true)} />
      {deleting && !state.offline && !state.localOnly && (
        <DeleteAccount state={state} close={() => open(false)} />
      )}
    </>
  );
}

function DeleteAccount({ state, close }: Props & { close: () => void }) {
  const { profile, storage } = state;
  const { locale, theme, id } = profile!;
  const t = deletionText[locale];
  const [confirmed, confirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const unsynced =
    storage.local?.issue ||
    storage.local?.data.queue.length ||
    (storage.available && !storage.device);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || lock.current || state.offline || state.localOnly) return;
    const input = event.currentTarget.elements.namedItem(
      "password",
    ) as HTMLInputElement;
    const password = input.value;
    input.value = "";
    lock.current = true;
    wait(true);
    setError(null);
    try {
      const result = await scheduleDeletion(id, password);
      await state.suspend(id, result.deleteAt);
    } catch (issue) {
      const status = issue instanceof AccountError ? issue.status : 0;
      if ([401, 403, 409].includes(status)) {
        close();
        state.recheck();
      } else {
        setError(
          status === 400
            ? t.invalid
            : status === 404
              ? t.unavailable
              : status === 429
                ? state.t.busy
                : t.unclear,
        );
        // The server might have accepted the request just before the connection closed.
        if (status === 0 || status >= 500) state.retry();
      }
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <Sheet
      title={t.title}
      theme={theme}
      locale={locale}
      label={t.back}
      busy={busy}
      onClose={close}
    >
      <form
        className="carbon-form deletion-form"
        data-delete-form
        onSubmit={submit}
      >
        <strong>
          <bdi>{profile!.email}</bdi>
        </strong>
        <p>{t.access}</p>
        <p>{t.period}</p>
        <p>{t.device}</p>
        {!!unsynced && <Notice kind="offline">{t.unsynced}</Notice>}
        <Field
          label={state.t.password}
          type="password"
          autoComplete="current-password"
          name="password"
          maxLength={128}
          required
          disabled={busy}
        />
        <label className="deletion-confirm">
          <input
            type="checkbox"
            required
            data-delete-consent
            checked={confirmed}
            disabled={busy}
            onChange={(event) => confirm(event.target.checked)}
          />
          {t.agree}
        </label>
        {error && (
          <div data-delete-error>
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        <div className="deletion-actions">
          <Button variant="outline" onClick={close} disabled={busy}>
            {t.back}
          </Button>
          <Button
            variant="outline"
            type="submit"
            data-delete-submit
            disabled={busy || !confirmed}
          >
            {busy ? t.checking : t.schedule}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

export function PendingDeletion({
  state,
  deadline,
}: Props & { deadline: string }) {
  const {
    prefs: { locale },
    busy,
    offline,
    message,
    undoDeletion,
    dismissDeletion,
  } = state;
  const t = deletionText[locale];
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), []);
  const when = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "shortOffset",
  }).format(new Date(deadline));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    (
      event.currentTarget.elements.namedItem("password") as HTMLInputElement
    ).value = "";
    void undoDeletion({
      email: String(data.get("email")).trim(),
      password: String(data.get("password")),
    });
  }
  return (
    <div data-delete-pending>
      <h1 tabIndex={-1} ref={heading}>
        {t.pending}
      </h1>
      <div className="deletion-deadline">
        <CalendarClock size={23} aria-hidden />
        <p>
          {t.deadline}
          <time dateTime={deadline}>{when}</time>
        </p>
      </div>
      <p className="lead">{t.recover}</p>
      <form
        className="carbon-form"
        onSubmit={submit}
        inert={busy}
        aria-busy={busy}
      >
        <Field
          name="email"
          label={state.t.email}
          type="email"
          autoComplete="username"
          maxLength={254}
          required
          autoCapitalize="none"
          spellCheck={false}
        />
        <Field
          name="password"
          type="password"
          label={state.t.password}
          autoComplete="current-password"
          required
          maxLength={128}
        />
        {message && <Notice kind="error">{message}</Notice>}
        <Button type="submit" data-cancel-deletion disabled={busy || offline}>
          <ShieldCheck size={19} />
          {busy ? state.t.checking : t.cancel}
        </Button>
        <Button
          variant="quiet"
          data-leave-deletion
          disabled={busy}
          onClick={dismissDeletion}
        >
          {t.leave}
        </Button>
      </form>
    </div>
  );
}
