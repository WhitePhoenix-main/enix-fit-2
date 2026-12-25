import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AccountError,
  changeCoaching,
  getPrograms,
  type CoachBook,
  type CoachCommand,
  type Profile,
  type ProgramView,
} from "@enix/api-client";
import { coachText, scheduleText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import { hasCoachEdits } from "../programs/schedule";
import { Identity, Scopes } from "./Book";
import { Editor, Proposal } from "./Proposal";
import {
  command,
  civilDay,
  failureOf,
  initial,
  permissionLink,
  refreshNeeded,
  validate,
  type Draft,
  type Failure,
  type Intent,
  type Snapshot,
} from "./coachModel";
export type Form = { intent: Intent; revision: number };
type Props = Form &
  Snapshot & {
    profile: Profile;
    close: () => void;
    reload: () => void;
    onBusy: (busy: boolean) => void;
    done: (book: CoachBook, request: CoachCommand) => void;
    blocked: (reason: Failure) => void;
  };
export function Confirm({
  profile,
  intent,
  revision,
  book,
  room,
  close,
  reload,
  onBusy,
  done,
  blocked,
}: Props) {
  const { id: userId, locale, theme } = profile,
    t = coachText[locale],
    s = scheduleText[locale];
  const { action } = intent,
    id = "id" in intent ? intent.id : null;
  const [draft, setDraft] = useState(() => initial(intent, room));
  const [busy, wait] = useState(false);
  const [pending, retain] = useState<CoachCommand | null>(null);
  const [failure, fail] = useState<Failure | null>(null);
  const [programs, load] = useState<ProgramView[] | null>(null);
  const [fetchError, setFetchError] = useState<Failure | null>(null);
  const [attempt, retry] = useState(0);
  const submitting = useRef(false),
    mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (action !== "assign") return;
    const controller = new AbortController();
    setFetchError(null);
    void getPrograms(userId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.userId !== userId) return blocked("access");
        load(result.programs);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const reason =
          e instanceof AccountError ? failureOf(e.status, e.code) : "failed";
        if (reason === "access" || reason === "tier") return blocked(reason);
        setFetchError(reason);
      });
    return () => controller.abort();
  }, [userId, action, attempt, blocked]);
  const stale = !pending && book.revision !== revision;
  const check = validate(intent, draft, { book, room }, programs ?? []);
  const error = stale
    ? "stale"
    : !pending && refreshNeeded(check.error)
      ? check.error
      : failure;
  const loading = action === "assign" && !programs?.length;
  const disabled = busy || !!pending || refreshNeeded(error);
  const link = room?.link ?? book.links.find((l) => l.id === id);
  const chosen = programs?.find((row) => row.id === draft.programId);
  const workout =
    intent.action === "comment"
      ? room?.workouts.find((w) => w.id === intent.workoutId)
      : null;
  const proposal = room?.proposals.find((p) => p.id === id);
  const assignment = room?.assignments.find(
    (a) => a.id === (proposal?.assignmentId ?? workout?.assignmentId ?? id),
  );
  function update(patch: Partial<Draft>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    fail(null);
  }
  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (submitting.current || stale || loading || refreshNeeded(error)) return;
    if (!pending && !check.fields) {
      fail(check.error);
      return;
    }
    const request = pending ?? command(check.fields!, book);
    submitting.current = true;
    wait(true);
    onBusy(true);
    fail(null);
    try {
      const next = await changeCoaching(userId, request);
      if (mounted.current) done(next, request);
    } catch (e: unknown) {
      if (!mounted.current) return;
      const reason =
        e instanceof AccountError
          ? failureOf(e.status, e.code, action)
          : "unconfirmed";
      if (reason === "access" || reason === "missing" || reason === "tier")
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
  const seen = useRef(false);
  useEffect(() => {
    if (action === "seen" && !seen.current) {
      seen.current = true;
      void submit();
    }
  });
  const response = (
    <>
      {busy && (
        <p role="status" data-coach-busy>
          {t.pending}
        </p>
      )}
      {error && (
        <div data-coach-form-error>
          <Notice kind="error">{t.errors[error]}</Notice>
        </div>
      )}
    </>
  );
  const buttons = (
    <div className="cw-actions cw-end">
      <Button
        data-coach-cancel
        variant="outline"
        disabled={busy}
        onClick={close}
      >
        {t.cancel}
      </Button>
      {refreshNeeded(error) ? (
        <Button data-coach-reload onClick={reload}>
          {t.reload}
        </Button>
      ) : pending ? (
        <Button type="submit" data-coach-resend disabled={busy}>
          {t.retry}
        </Button>
      ) : (
        action !== "seen" &&
        !loading && (
          <Button type="submit" data-coach-submit disabled={busy}>
            {action === "permissions" ? t.savePermissions : t.actions[action]}
          </Button>
        )
      )}
    </div>
  );
  if (action === "seen")
    return (
      <form onSubmit={submit} className="cw-stack">
        {response}
        {!busy && buttons}
      </form>
    );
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
        className="cw-form cw-stack"
        data-coach-form={action}
        onSubmit={submit}
      >
        {link && <Identity {...{ link, locale }} />}
        {assignment && (
          <strong>
            <bdi>{assignment.name}</bdi> · {t.assignmentVersion}{" "}
            {assignment.version}
          </strong>
        )}
        {(action === "invite" || action === "claim") && (
          <>
            <p>{t.codeNote}</p>
            {action === "claim" && (
              <Field
                data-coach-code
                label={t.code}
                value={draft.code}
                onChange={(event) => update({ code: event.target.value })}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={error === "code" || error === "invalidCode"}
                disabled={disabled}
                required
              />
            )}
            <Field
              data-coach-alias
              label={t.alias}
              value={draft.alias}
              onChange={(event) => update({ alias: event.target.value })}
              spellCheck={false}
              autoCorrect="off"
              aria-invalid={error === "alias"}
              disabled={disabled}
              required
            />
            <p className="cw-sub">{t.aliasNote}</p>
          </>
        )}
        {(action === "permissions" || action === "claim") && (
          <>
            {action === "claim" && (
              <p>
                {t.limits} {t.future}
              </p>
            )}
            <div
              className="cw-stack cw-inset"
              role="group"
              aria-label={t.permissions}
            >
              <label className="cw-check">
                <input
                  type="checkbox"
                  data-coach-results
                  checked={draft.results}
                  disabled={disabled}
                  onChange={(event) =>
                    update({
                      results: event.target.checked,
                      feedback: false,
                      setDetails: false,
                    })
                  }
                />
                <span className="cw-notes">
                  <strong>{t.results}</strong>
                  <span className="cw-sub">{t.scopes}</span>
                </span>
              </label>
              {permissionLink(intent, room) && (
                <label className="cw-check">
                  <input
                    type="checkbox"
                    data-coach-set-details
                    checked={draft.results && draft.setDetails}
                    disabled={disabled || !draft.results}
                    onChange={(event) =>
                      update({ setDetails: event.target.checked })
                    }
                  />
                  <span className="cw-notes">
                    <strong>{t.setDetails}</strong>
                    <span className="cw-sub">{t.setDetailsHint}</span>
                  </span>
                </label>
              )}
              <label className="cw-check">
                <input
                  type="checkbox"
                  data-coach-feedback
                  checked={draft.feedback}
                  disabled={disabled || !draft.results}
                  onChange={(event) =>
                    update({ feedback: event.target.checked })
                  }
                />
                <span className="cw-notes">
                  <strong>{t.feedback}</strong>
                  <span className="cw-sub">{t.talk}</span>
                </span>
              </label>
            </div>
            {action === "permissions" ? (
              <>
                <p className="cw-sub">{t.restore}</p>
                <p className="cw-sub">{t.future}</p>
              </>
            ) : (
              <p className="cw-sub">{t.setDetailsLater}</p>
            )}
            <p className="cw-sub">{t.privacy}</p>
          </>
        )}
        {action === "cancelInvite" && (
          <>
            <strong>
              {t.alias} · <bdi>{book.invite?.alias}</bdi>
            </strong>
            <p>{t.cancelCode}</p>
          </>
        )}
        {action === "accept" && link && (
          <>
            <p>{t.verify}</p>
            <Scopes {...{ link, locale }} />
            <p className="cw-sub">
              {t.limits} {t.privacy}
            </p>
          </>
        )}
        {(action === "decline" || action === "cancel") && <p>{t.cancelNote}</p>}
        {action === "revoke" && <p>{t.revokeNote}</p>}
        {action === "assign" &&
          (fetchError ? (
            <div data-coach-form-error>
              <Notice kind="error">
                {t.errors[fetchError]}
                <Button
                  variant="outline"
                  data-coach-reload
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
              <a className="cw-link" href="#plans">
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
                  data-coach-program
                  value={chosen?.id ?? ""}
                  aria-invalid={error === "program"}
                  onChange={(event) =>
                    update({ programId: event.target.value, consent: false })
                  }
                >
                  <option value="">{t.select}</option>
                  {programs.map((row, index) => (
                    <option value={row.id} key={row.id}>
                      {index + 1}. {row.plan.name} · {s.version} {row.version}
                    </option>
                  ))}
                </select>
              </label>
              {chosen && (
                <div className="cw-notes cw-inset">
                  <strong>
                    <bdi>{chosen.plan.name}</bdi> · {s.version} {chosen.version}
                  </strong>
                  {hasCoachEdits(chosen) && <p>{s.baseOnly}</p>}
                </div>
              )}
              <p>{t.terms}</p>
              <label className="cw-check">
                <input
                  type="checkbox"
                  required
                  disabled={disabled}
                  data-coach-consent
                  checked={draft.consent}
                  aria-invalid={error === "consent"}
                  onChange={(event) =>
                    update({ consent: event.target.checked })
                  }
                />
                {t.consent}
              </label>
            </>
          ))}
        {action === "take" && link && (
          <>
            <p>{t.takeNote}</p>
            <Scopes {...{ link, locale }} />
            <p>{t.future}</p>
            <p className="cw-sub">{t.replace}</p>
          </>
        )}
        {action === "comment" && workout && (
          <>
            <p>
              <time dateTime={workout.date}>
                {civilDay(workout.date, locale)}
              </time>{" "}
              · {t.done} {workout.completedSets} / {workout.plannedSets} ·{" "}
              {t.reps} {workout.reps}
            </p>
            <Field
              data-coach-text
              required
              label={t.text}
              value={draft.text}
              onChange={(event) => update({ text: event.target.value })}
              aria-invalid={error === "text"}
              disabled={disabled}
            />
            <p className="cw-sub">{t.textNote}</p>
          </>
        )}
        {action === "propose" && room && assignment && (
          <Editor
            slots={room.upcoming}
            {...{ assignment, locale, draft, update, error, disabled }}
          />
        )}
        {(action === "approve" ||
          action === "reject" ||
          action === "withdraw") &&
          room &&
          assignment &&
          proposal && (
            <>
              <Proposal
                {...{ proposal, assignment, locale }}
                asCoach={room.link.asCoach}
                slots={room.upcoming}
              />
              {action === "approve" ? (
                <>
                  <p>{t.apply}</p>
                  <p className="cw-sub">{t.replace}</p>
                  <p className="cw-sub">{t.offlineConflict}</p>
                </>
              ) : (
                <p>{t.noChange}</p>
              )}
            </>
          )}
        {response}
        {buttons}
      </form>
    </Sheet>
  );
}
