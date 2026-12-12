import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AccountError,
  changeSocial,
  getPrograms,
  type Profile,
  type ProgramView,
  type SocialBook,
  type SocialCommand,
} from "@enix/api-client";
import { scheduleText, socialText } from "@enix/i18n";
import { hasCoachEdits } from "../programs/schedule";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import {
  emptyInput,
  validate,
  socialCommand,
  failureOf,
  refreshNeeded,
  friendFor,
  displayName,
  connectionId,
  type Intent,
  type Input,
  type Failure,
} from "./socialModel";

type Props = {
  profile: Profile;
  book: SocialBook;
  intent: Intent;
  revision: number;
  close: () => void;
  onBusy: (busy: boolean) => void;
  done: (book: SocialBook, command: SocialCommand) => void;
  blocked: (failure: Failure) => void;
  reload: () => void;
};
export function ActionSheet({
  profile,
  book,
  intent,
  revision,
  close,
  onBusy,
  done,
  blocked,
  reload,
}: Props) {
  const { id, locale, theme } = profile,
    t = socialText[locale],
    s = scheduleText[locale];
  const { action } = intent;
  const [input, edit] = useState<Input>(() => emptyInput(intent));
  const [busy, wait] = useState(false);
  const [pending, retain] = useState<SocialCommand | null>(null);
  const [failure, fail] = useState<Failure | null>(null);
  const [programs, load] = useState<ProgramView[] | null>(null);
  const [fetchError, setFetchError] = useState<Failure | null>(null);
  const [attempt, retry] = useState(0);
  const submitting = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (action !== "share") return;
    const controller = new AbortController();
    setFetchError(null);
    void getPrograms(id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.userId !== id) return blocked("access");
        load(result.programs);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const reason =
          e instanceof AccountError ? failureOf(e.status, e.code) : "failed";
        if (reason === "access") return blocked(reason);
        setFetchError(reason);
      });
    return () => controller.abort();
  }, [id, action, attempt, blocked]);
  const stale = !pending && book.revision !== revision;
  const error = stale ? "stale" : failure;
  const loading = action === "share" && !programs;
  const disabled = busy || !!pending || stale;
  const contact =
    "id" in intent ? book.contacts.find((c) => c.id === intent.id) : null;
  const share =
    "id" in intent ? book.shares.find((row) => row.id === intent.id) : null;
  const friend = share && friendFor(book, share);
  const chosen = programs?.find((row) => row.id === input.programId);
  const selected = book.contacts.find(
    (c) => c.id === input.contactId && c.status === "friends",
  );
  const friends = book.contacts.filter((c) => c.status === "friends");
  function update(patch: Partial<Input>) {
    edit((previous) => ({ ...previous, ...patch }));
    fail(null);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || stale || loading || refreshNeeded(error)) return;
    let request = pending;
    if (!request) {
      const result = validate(intent, input, book, programs ?? []);
      if (!result.fields) {
        fail(result.error);
        return;
      }
      request = socialCommand(result.fields, book);
    }
    submitting.current = true;
    wait(true);
    onBusy(true);
    fail(null);
    try {
      const next = await changeSocial(id, request);
      if (mounted.current) done(next, request);
    } catch (e: unknown) {
      if (!mounted.current) return;
      const reason =
        e instanceof AccountError
          ? failureOf(e.status, e.code, action)
          : "unconfirmed";
      if (
        reason === "access" ||
        (reason === "missing" && (action === "import" || action === "revoke"))
      )
        return blocked(reason);
      retain(reason === "unconfirmed" || reason === "busy" ? request : null);
      fail(reason);
    } finally {
      submitting.current = false;
      if (mounted.current) {
        wait(false);
        onBusy(false);
      }
    }
  }
  return (
    <Sheet
      title={t.prompts[action]}
      label={t.close}
      {...{ locale, theme, busy }}
      onClose={close}
    >
      <form
        noValidate
        autoComplete="off"
        className="so-stack so-form"
        data-social-form={action}
        onSubmit={submit}
      >
        {action === "visibility" && (
          <>
            <strong>
              {t.name} · <bdi>{profile.displayName}</bdi>
            </strong>
            <p>{book.showName ? t.hideInfo : t.showInfo}</p>
          </>
        )}
        {(action === "invite" || action === "claim") && (
          <>
            <p>{t.notes[action]}</p>
            {action === "claim" && (
              <Field
                data-social-code
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                label={t.code}
                disabled={disabled}
                value={input.code}
                aria-invalid={error === "code" || error === "invalidCode"}
                onChange={(event) => update({ code: event.target.value })}
              />
            )}
            <Field
              data-social-alias
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              required
              label={t.alias}
              value={input.alias}
              disabled={disabled}
              aria-invalid={error === "alias"}
              onChange={(event) => update({ alias: event.target.value })}
            />
            <p className="so-meta">{t.aliasNote}</p>
          </>
        )}
        {action === "cancelInvite" && (
          <>
            <strong>
              {t.myAlias} · <bdi>{book.invite?.alias}</bdi>
            </strong>
            <p>{t.notes.cancelInvite}</p>
          </>
        )}
        {(action === "accept" ||
          action === "decline" ||
          action === "cancel" ||
          action === "remove") && (
          <>
            <div>
              <strong>
                <bdi>{contact?.alias}</bdi>
              </strong>
              <p className="so-meta">
                {t.myAlias} · <bdi>{contact?.myAlias}</bdi>
              </p>
            </div>
            {contact && (
              <p>
                {t.connection} · <code>{connectionId(contact)}</code>
              </p>
            )}
            {action === "accept" && <p className="so-info">{t.verify}</p>}
            <p>
              {action === "accept"
                ? t.acceptInfo
                : action === "remove"
                  ? t.removeInfo
                  : t.notes[action]}
            </p>
          </>
        )}
        {(action === "invite" || action === "claim" || action === "accept") &&
          book.showName && (
            <p className="so-info">
              {t.showInfo} <bdi>{profile.displayName}</bdi>
            </p>
          )}
        {action === "share" &&
          (fetchError ? (
            <div data-social-form-error>
              <Notice kind="error">
                {t.errors[fetchError]}
                <Button
                  variant="outline"
                  data-social-reload
                  onClick={() => retry(attempt + 1)}
                >
                  {t.reload}
                </Button>
              </Notice>
            </div>
          ) : !programs ? (
            <Notice kind="loading">{t.loading}</Notice>
          ) : !programs.length ? (
            <>
              <Notice kind="empty">{t.noPrograms}</Notice>
              <a className="so-link" href="#plans">
                {t.plans}
              </a>
            </>
          ) : (
            <>
              <label className="field">
                {t.program}
                <select
                  required
                  disabled={disabled}
                  data-social-program
                  value={chosen?.id ?? ""}
                  aria-invalid={error === "program"}
                  onChange={(event) =>
                    update({ programId: event.target.value, consent: false })
                  }
                >
                  <option value="">{t.chooseProgram}</option>
                  {programs.map((row, index) => (
                    <option value={row.id} key={row.id}>
                      {index + 1}. {row.plan.name} · {s.version} {row.version}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                {t.recipient}
                <select
                  required
                  disabled={disabled}
                  data-social-friend
                  value={selected?.id ?? ""}
                  aria-invalid={error === "recipient"}
                  onChange={(event) =>
                    update({ contactId: event.target.value, consent: false })
                  }
                >
                  <option value="">{t.chooseRecipient}</option>
                  {friends.map((row) => (
                    <option value={row.id} key={row.id}>
                      {connectionId(row)} · {row.alias}
                    </option>
                  ))}
                </select>
              </label>
              {(chosen || selected) && (
                <div className="so-info">
                  {chosen && (
                    <p>
                      <bdi>{chosen.plan.name}</bdi> · {s.version}{" "}
                      {chosen.version}
                    </p>
                  )}
                  {chosen && hasCoachEdits(chosen) && <p>{s.baseOnly}</p>}
                  {selected && (
                    <p>
                      {t.recipient} · <bdi>{selected.alias}</bdi>
                      {displayName(selected) && (
                        <>
                          {" "}
                          · <bdi>{displayName(selected)}</bdi>
                        </>
                      )}{" "}
                      · {t.myAlias} · <bdi>{selected.myAlias}</bdi> ·{" "}
                      {t.connection} · <code>{connectionId(selected)}</code>
                    </p>
                  )}
                </div>
              )}
              <p>
                {t.verify} {t.shareTerms}
              </p>
              <label className="so-consent">
                <input
                  type="checkbox"
                  required
                  disabled={disabled}
                  data-social-consent
                  checked={input.consent}
                  aria-invalid={error === "consent"}
                  onChange={(event) =>
                    update({ consent: event.target.checked })
                  }
                />
                {t.consent}
              </label>
            </>
          ))}
        {(action === "import" || action === "revoke") && (
          <>
            <strong>
              <bdi>{share?.name}</bdi> · {s.version} {share?.version}
            </strong>
            <p>
              {share?.sent ? t.sent : t.received} · <bdi>{friend?.alias}</bdi>
              {friend && (
                <>
                  {" "}
                  · <code>{connectionId(friend)}</code>
                </>
              )}
            </p>
            <p>{action === "revoke" ? t.revokeInfo : t.importNote}</p>
          </>
        )}
        <p className="so-meta">{t.privacyNote}</p>
        {busy && (
          <p role="status" data-social-busy>
            {t.pending}
          </p>
        )}
        {error && (
          <div data-social-form-error>
            <Notice kind="error">{t.errors[error]}</Notice>
          </div>
        )}
        <div className="so-actions so-end">
          <Button
            variant="outline"
            data-social-cancel
            disabled={busy}
            onClick={close}
          >
            {t.cancel}
          </Button>
          {refreshNeeded(error) ? (
            <Button data-social-reload onClick={reload}>
              {t.reload}
            </Button>
          ) : pending ? (
            <Button type="submit" data-social-resend disabled={busy}>
              {t.retry}
            </Button>
          ) : (
            !loading &&
            !(action === "share" && !programs?.length) && (
              <Button type="submit" data-social-submit disabled={busy}>
                {t.actions[action]}
              </Button>
            )
          )}
        </div>
      </form>
    </Sheet>
  );
}
