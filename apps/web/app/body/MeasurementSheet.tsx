import { useLayoutEffect, useRef, useState } from "react";
import { Check, RefreshCw, Trash2 } from "lucide-react";
import {
  AccountError,
  changeBody,
  type BodyBook,
  type BodyCommand,
  type Profile,
} from "@enix/api-client";
import { bodyText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import {
  commandFor,
  dateText,
  failureOf,
  maximumDate,
  minimumDate,
  metricName,
  units,
  validate,
  type FormState,
  type Failure,
} from "./bodyModel";

type Props = {
  book: BodyBook;
  profile: Profile;
  initial: FormState;
  close: () => void;
  reload: () => void;
  onSaved: (next: BodyBook, command: BodyCommand) => void;
  deny: () => void;
};

export function MeasurementSheet({
  book,
  profile,
  initial,
  close,
  reload,
  onSaved,
  deny,
}: Props) {
  const { id, locale: lang, theme } = profile,
    t = bodyText[lang];
  const [draft, set] = useState(initial);
  const [busy, wait] = useState(false);
  const [checked, check] = useState(false);
  const [server, fail] = useState<Failure | null>(null);
  const [retry, remember] = useState<BodyCommand | null>(null);
  const lock = useRef(false),
    alive = useRef(true);
  const form = useRef<HTMLFormElement>(null),
    focus = useRef(false);
  const { action, metric } = draft;
  const remove = action === "removeEntry" || action === "clearGoal";
  const entry = action === "addEntry" || action === "editEntry";
  const adding = action === "addMetric";
  const percent = metric === "fat";
  const title =
    action === "setGoal" && book.goals.some((g) => g.metric === metric)
      ? t.changeGoal
      : t.labels[action];
  const validation = validate(draft, book),
    error = server ?? (checked ? validation.error : null);
  const conflict = error === "conflict" || error === "metricLimit";
  const unavailable = !!retry || conflict;
  const badName = error === "name" || error === "duplicateMetric",
    badDate = error === "date" || error === "duplicateDay",
    badValue = error === "value" || error === "percent";
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  function focusIssue() {
    const target = form.current?.querySelector<HTMLElement>(
      "[aria-invalid=true],[data-body-form-error]",
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }
  useLayoutEffect(() => {
    if (focus.current) {
      focus.current = false;
      focusIssue();
    }
  });
  function change(patch: Partial<FormState>) {
    fail(null);
    set({ ...draft, ...patch });
  }
  async function send(command: BodyCommand) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail(null);
    try {
      const next = await changeBody(id, command);
      if (!alive.current) return;
      if (next.userId !== id) {
        deny();
        return;
      }
      onSaved(next, command);
    } catch (reason) {
      if (!alive.current) return;
      const failure =
        reason instanceof AccountError
          ? failureOf(reason.status, reason.code)
          : "unconfirmed";
      if (failure === "access") {
        deny();
        return;
      }
      fail(failure);
      remember(
        failure === "unconfirmed" || failure === "busy" ? command : null,
      );
      focus.current = true;
    } finally {
      lock.current = false;
      if (alive.current) wait(false);
    }
  }
  function submit() {
    if (unavailable || lock.current) return;
    if (!validation.values) {
      if (checked) focusIssue();
      else {
        focus.current = true;
        check(true);
      }
      return;
    }
    void send(commandFor(validation.values));
  }
  const dismiss = () => {
    if (!lock.current) (retry ? reload : close)();
  };
  return (
    <Sheet
      title={title}
      locale={lang}
      theme={theme}
      label={t.close}
      onClose={dismiss}
      busy={busy}
    >
      <form
        ref={form}
        noValidate
        className="bm-form"
        data-body-form={action}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {!adding && (
          <p className="bm-metric-name">{metricName(book, metric, lang)}</p>
        )}
        {remove ? (
          <div className="bm-confirm">
            <strong>
              {action === "removeEntry" && dateText(draft.date, lang) + " · "}
              {draft.value} {t.units[draft.unit]}
            </strong>
            <p>{action === "removeEntry" ? t.confirmEntry : t.confirmGoal}</p>
          </div>
        ) : (
          <fieldset disabled={busy || unavailable}>
            {adding ? (
              <div>
                <Field
                  data-body-name
                  required
                  label={t.name}
                  type="text"
                  value={draft.name}
                  autoComplete="off"
                  placeholder={t.placeholder}
                  aria-invalid={badName}
                  aria-describedby={badName ? "bm-error" : "bm-name-note"}
                  onChange={(event) => change({ name: event.target.value })}
                />
                <p id="bm-name-note" className="bm-hint">
                  {t.nameHint}
                </p>
              </div>
            ) : (
              <>
                {entry && (
                  <Field
                    required
                    label={t.date}
                    data-body-date
                    type="date"
                    min={minimumDate}
                    max={maximumDate}
                    value={draft.date}
                    aria-invalid={badDate}
                    aria-describedby={badDate ? "bm-error" : undefined}
                    onChange={(event) => change({ date: event.target.value })}
                  />
                )}
                <div>
                  <div className="bm-inputs">
                    <Field
                      required
                      label={t.reading}
                      type="text"
                      data-body-value
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft.value}
                      aria-invalid={badValue}
                      aria-describedby={badValue ? "bm-error" : "bm-value-note"}
                      onChange={(event) =>
                        change({ value: event.target.value })
                      }
                    />
                    <label className="field">
                      {t.unit}
                      <select
                        data-body-unit
                        value={draft.unit}
                        disabled={percent}
                        onChange={(event) => {
                          const unit = units(metric).find(
                            (u) => u === event.target.value,
                          );
                          if (unit) change({ unit });
                        }}
                      >
                        {units(metric).map((u) => (
                          <option key={u} value={u}>
                            {t.units[u]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <p id="bm-value-note" className="bm-hint">
                    {percent ? t.fatHint : t.numberHint + " " + t.unitHint}
                  </p>
                </div>
              </>
            )}
          </fieldset>
        )}
        {error && (
          <div
            data-body-form-error
            data-body-duplicate={error === "duplicateDay" ? true : undefined}
            data-body-conflict={conflict ? true : undefined}
            id="bm-error"
            tabIndex={-1}
          >
            <Notice kind="error">{t.errors[error]}</Notice>
          </div>
        )}
        <div className="bm-dialog-actions">
          {conflict ? (
            <Button data-body-reload onClick={reload}>
              <RefreshCw size={17} />
              {t.reload}
            </Button>
          ) : retry ? (
            <Button
              data-body-resend
              disabled={busy}
              onClick={() => void send(retry)}
            >
              <RefreshCw size={17} />
              {busy ? t.saving : t.retry}
            </Button>
          ) : (
            <Button
              type="submit"
              data-body-submit
              disabled={busy}
              className={remove ? "bm-danger" : undefined}
            >
              {remove ? <Trash2 size={17} /> : <Check size={18} />}
              {busy ? t.saving : remove ? t.delete : t.save}
            </Button>
          )}
          <Button
            variant="outline"
            data-body-cancel
            disabled={busy}
            onClick={dismiss}
          >
            {t.cancel}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
