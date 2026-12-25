"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { Button, Field, Segment, Sheet } from "@enix/ui";
import { builderText, editorText, libraryText } from "@enix/i18n";
import type { WorkoutSet } from "@enix/api-client";
import {
  chooseStructure,
  editorContext,
  editSet,
  emptyPart,
  hasHiddenError,
  MAX_PARTS,
  readSet,
  type EffortGoal,
  type Errors,
  type Part,
  type SetForm,
} from "./setForm";
import "./set-editor.css";

type Props = {
  set: WorkoutSet;
  goal?: EffortGoal;
  index: number;
  exercise: string;
  load: string;
  unit: "kg" | "lb";
  locale: "ru" | "en";
  theme: "dark" | "light";
  busy?: boolean;
  onClose: () => void;
  onSave: (value: WorkoutSet) => void;
  onSkip?: (value: WorkoutSet) => void;
  onRemove: () => void;
};

type InputProps = {
  name: string;
  label: string;
  value: string;
  error?: string;
  decimal?: boolean;
  placeholder?: string;
  hint?: string;
  onChange: (value: string) => void;
};
function Measure({
  name,
  label,
  value,
  error,
  decimal,
  placeholder,
  hint,
  onChange,
}: InputProps) {
  const id = useId();
  return (
    <div>
      <Field
        name={name}
        label={label}
        value={value}
        inputMode={decimal ? "decimal" : "numeric"}
        autoComplete="off"
        placeholder={placeholder}
        data-long={value.length > 6 || undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? id : hint}
      />
      {error && (
        <p id={id} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SetEditor({
  set,
  goal,
  index,
  exercise,
  load,
  unit,
  locale,
  theme,
  onClose,
  onRemove,
  onSave,
  onSkip,
  busy = false,
}: Props) {
  const t = editorText[locale];
  const library = libraryText[locale];
  const weightLabel =
    (load === "perDumbbell"
      ? builderText[locale].singleWeight
      : load === "total"
        ? builderText[locale].totalWeight
        : t.weight) +
    ", " +
    library[unit];
  const withWeight = load !== "bodyweight";
  const context = editorContext(set, goal);
  const [form, setForm] = useState(() => editSet(set, locale));
  const [more, setMore] = useState(context.expanded);
  const [attempt, setAttempt] = useState<{ done: boolean } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const editor = useRef<HTMLFormElement>(null);
  const moreId = useId();
  const effortHint = useId();
  const noteError = useId();
  const regular = form.structure === "regular";
  const validation = attempt && readSet(form, load, attempt.done);
  const errors: Errors = validation && !validation.ok ? validation.errors : {};
  function error(name: string) {
    const code = errors[name];
    return code ? t.errors[code] : undefined;
  }
  function change(patch: Partial<SetForm>) {
    setForm({ ...form, ...patch });
    setConfirm(false);
  }
  function changePart(index: number, patch: Partial<Part>) {
    change({
      segments: form.segments.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    });
  }
  // Focus the newly mounted field during this commit. A later animation
  // frame could steal focus from an athlete who has already moved on.
  const pendingFocus = useRef<string | null>(null);
  function focus(selector: string) {
    pendingFocus.current = selector;
  }
  useLayoutEffect(() => {
    const selector = pendingFocus.current;
    if (!selector) return;
    pendingFocus.current = null;
    const target = editor.current?.querySelector<HTMLElement>(selector);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  });
  // Mobile keyboards can shrink just the visual viewport, leaving dvh unchanged.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function fit() {
      const shade = editor.current?.closest<HTMLElement>(".enix-shade");
      if (!shade || !viewport) return;
      const resized =
        viewport.scale === 1 &&
        viewport.height < document.documentElement.clientHeight - 1;
      shade.style.setProperty(
        "--se-height",
        resized ? viewport.height + "px" : "",
      );
      shade.style.setProperty(
        "--se-top",
        resized ? viewport.offsetTop + "px" : "",
      );
      const active = document.activeElement;
      const scroller = editor.current?.querySelector(".se-scroll");
      if (
        !scroller ||
        !active ||
        !scroller.contains(active) ||
        viewport.scale !== 1
      )
        return;
      const field = active.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      if (field.top < box.top || field.bottom > box.bottom)
        scroller.scrollTop +=
          (field.top + field.bottom - box.top - box.bottom) / 2;
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
  function save(action: "done" | "draft" | "skip") {
    if (busy || confirm) return;
    const done = action === "done";
    const result = readSet(form, load, done);
    if (result.ok) {
      if (action === "skip") onSkip?.(result.value);
      else onSave(result.value);
    } else {
      setAttempt({ done });
      if (hasHiddenError(result.errors, context)) setMore(true);
      focus('[aria-invalid="true"], [data-invalid]');
    }
  }
  function partInput(part: Part, i: number, name: keyof Part, label: string) {
    const key = `segments.${i}.${name}`;
    return (
      <Measure
        label={label}
        name={key}
        value={part[name]}
        decimal={name === "weight"}
        error={error(key)}
        onChange={(value) => changePart(i, { [name]: value })}
      />
    );
  }
  function effort(name: "rir" | "rpe") {
    return (
      <Measure
        label={name.toUpperCase()}
        name={name}
        value={form[name]}
        decimal
        hint={name === context.primary ? effortHint : undefined}
        placeholder={name === "rir" ? "0–10" : "1–10"}
        error={error(name)}
        onChange={(value) => change({ [name]: value })}
      />
    );
  }
  const timing = (
    <div className="se-pair">
      <Measure
        label={t.duration}
        name="durationSeconds"
        value={form.durationSeconds}
        error={error("durationSeconds")}
        onChange={(durationSeconds) => change({ durationSeconds })}
      />
      <Measure
        label={t.distance}
        name="distanceMeters"
        value={form.distanceMeters}
        decimal
        error={error("distanceMeters")}
        onChange={(distanceMeters) => change({ distanceMeters })}
      />
    </div>
  );
  return (
    <Sheet
      title={t.title + " " + index}
      locale={locale}
      theme={theme}
      label={library.close}
      busy={busy}
      onClose={onClose}
    >
      <form
        className="set-editor"
        ref={editor}
        aria-busy={busy}
        inert={busy}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save("done");
        }}
      >
        <div className="se-scroll">
          <header>
            <strong>{exercise}</strong>
            <span>{library.loads[load as keyof typeof library.loads]}</span>
          </header>
          <Segment
            label={t.kind}
            value={form.kind}
            options={[
              ["work", t.work],
              ["warmup", t.warmup],
            ]}
            choose={(kind) => change({ kind })}
          />
          {regular ? (
            <>
              <div className="se-pair se-key" data-weighted={withWeight}>
                {withWeight && (
                  <Measure
                    label={weightLabel}
                    name="weight"
                    value={form.weight}
                    decimal
                    error={error("weight")}
                    onChange={(weight) => change({ weight })}
                  />
                )}
                <Measure
                  label={t.reps}
                  name="reps"
                  value={form.reps}
                  error={error("reps")}
                  onChange={(reps) => change({ reps })}
                />
                {effort(context.primary)}
              </div>
              {context.timed && timing}
              {form.segments.length > 0 && (
                <p className="se-help">{t.singleHint}</p>
              )}
            </>
          ) : (
            <div className="se-parts">
              <strong>
                {t[form.structure as "drop" | "restPause" | "myo"]}
              </strong>
              <p className="se-help">{t.partsHint}</p>
              {form.segments.map((part, i) => (
                <fieldset key={i}>
                  <legend>
                    {t.part} {i + 1}
                  </legend>
                  <div className="se-pair">
                    {withWeight && partInput(part, i, "weight", weightLabel)}
                    {partInput(part, i, "reps", t.reps)}
                    {partInput(part, i, "pauseSeconds", t.pause)}
                  </div>
                  <Button
                    variant="quiet"
                    className="se-icon"
                    aria-label={t.removePart + " " + (i + 1)}
                    onClick={() => {
                      change({
                        segments: form.segments.filter((_, idx) => idx !== i),
                      });
                      const next = Math.min(i, form.segments.length - 2);
                      focus(
                        next < 0
                          ? "[data-add-part]"
                          : `[name^="segments.${next}."]`,
                      );
                    }}
                  >
                    <X size={17} aria-hidden />
                  </Button>
                </fieldset>
              ))}
              {errors.segments && <p role="alert">{error("segments")}</p>}
              {form.segments.length < MAX_PARTS && (
                <Button
                  variant="outline"
                  data-add-part
                  data-invalid={errors.segments}
                  onClick={() => {
                    change({ segments: [...form.segments, emptyPart()] });
                    focus(`[name^="segments.${form.segments.length}."]`);
                  }}
                >
                  <Plus size={18} aria-hidden />
                  {t.add}
                </Button>
              )}
              {effort(context.primary)}
            </div>
          )}
          <p id={effortHint} className="se-help">
            {context.primary === "rir" ? t.rirHint : t.rpeHint}
          </p>
          <div className="se-tools">
            <Button
              variant="quiet"
              className="se-more"
              data-editor-more
              aria-expanded={more}
              aria-controls={moreId}
              onClick={() => setMore(!more)}
            >
              {t.more}
              <ChevronDown size={18} aria-hidden />
            </Button>
            {!set.done && onSkip && (
              <Button
                variant="quiet"
                data-skip-set
                onClick={() => save("skip")}
              >
                {t.skip}
              </Button>
            )}
          </div>
          <div id={moreId} hidden={!more}>
            <div className="se-options">
              {regular && !context.timed && timing}
              <div className="se-pair se-advanced">
                {effort(context.secondary)}
                <label className="field">
                  {t.structure}
                  <select
                    name="structure"
                    value={form.structure}
                    onChange={(e) => {
                      const structure = e.target.value;
                      change(chooseStructure(form, structure));
                      focus(
                        structure === "regular"
                          ? '[name="weight"], [name="reps"]'
                          : '[name^="segments.0."]',
                      );
                    }}
                  >
                    {(["regular", "drop", "restPause", "myo"] as const).map(
                      (s) => (
                        <option key={s} value={s}>
                          {t[s]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              <Segment
                label={t.role}
                value={form.role}
                options={[
                  ["normal", t.normal],
                  ["top", t.top],
                  ["backoff", t.backoff],
                ]}
                choose={(role) => change({ role })}
              />
              <Segment
                label={t.side}
                value={form.side}
                options={[
                  ["both", t.both],
                  ["left", t.left],
                  ["right", t.right],
                ]}
                choose={(side) => change({ side })}
              />
              <label className="se-check">
                <input
                  name="amrap"
                  type="checkbox"
                  checked={form.amrap}
                  onChange={(e) => change({ amrap: e.target.checked })}
                />
                {t.maximum}
              </label>
              {errors.options && (
                <p role="alert" data-invalid tabIndex={-1}>
                  {error("options")}
                </p>
              )}
              <label className="field">
                {t.notes}
                <textarea
                  name="notes"
                  rows={2}
                  maxLength={400}
                  value={form.notes}
                  aria-invalid={!!errors.notes}
                  aria-describedby={errors.notes ? noteError : undefined}
                  onChange={(e) => change({ notes: e.target.value })}
                />
              </label>
              {errors.notes && (
                <p role="alert" id={noteError}>
                  {error("notes")}
                </p>
              )}
            </div>
          </div>
        </div>
        <footer>
          {confirm ? (
            <>
              <strong role="alert">{t.confirm}</strong>
              <Button
                variant="outline"
                data-keep
                onClick={() => {
                  setConfirm(false);
                  focus("[data-delete]");
                }}
              >
                {t.cancel}
              </Button>
              <Button className="se-danger" onClick={onRemove}>
                {t.removeNow}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="quiet"
                className="se-icon"
                data-delete
                aria-label={t.remove}
                onClick={() => {
                  if (!set.done) return onRemove();
                  setConfirm(true);
                  focus("[data-keep]");
                }}
              >
                <Trash2 size={18} aria-hidden />
              </Button>
              {!set.done && (
                <Button variant="outline" onClick={() => save("draft")}>
                  {t.draft}
                </Button>
              )}
              <Button type="submit">
                <Check size={18} aria-hidden />
                {set.done ? t.save : t.done}
              </Button>
            </>
          )}
        </footer>
      </form>
    </Sheet>
  );
}
