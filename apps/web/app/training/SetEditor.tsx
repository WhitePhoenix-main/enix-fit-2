"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { Button, Field, Segment, Sheet } from "@enix/ui";
import { libraryText } from "@enix/i18n";
import type { WorkoutSet } from "@enix/api-client";
import {
  chooseStructure,
  editSet,
  emptyPart,
  MAX_PARTS,
  readSet,
  type Errors,
  type Part,
  type SetForm,
} from "./setForm";
import "./set-editor.css";

type Props = {
  set: WorkoutSet;
  index: number;
  exercise: string;
  load: string;
  unit: "kg" | "lb";
  locale: "ru" | "en";
  theme: "dark" | "light";
  busy?: boolean;
  onClose: () => void;
  onSave: (value: WorkoutSet) => void;
  onRemove: () => void;
};

const ru = {
  title: "Подход",
  kind: "Назначение",
  work: "Рабочий",
  warmup: "Разминка",
  weight: "Вес",
  reps: "Повторения",
  duration: "Время, с",
  distance: "Дистанция, м",
  more: "Дополнительно",
  role: "Роль подхода",
  normal: "Обычный",
  side: "Сторона",
  both: "Обе",
  left: "Левая",
  right: "Правая",
  maximum: "AMRAP · максимум повторений",
  structure: "Структура",
  regular: "Обычный подход",
  drop: "Дроп-сет",
  restPause: "Rest-pause",
  myo: "Myo-reps",
  part: "Часть",
  pause: "Пауза, с",
  add: "Добавить часть",
  removePart: "Убрать часть",
  partsHint:
    "Укажите паузу перед каждой частью. Вместо общих значений сохранятся отдельные части.",
  singleHint: "Сохранится один подход без отдельных частей.",
  notes: "Заметка к подходу",
  draft: "Черновик",
  done: "Выполнено",
  save: "Сохранить",
  remove: "Удалить подход",
  confirm: "Удалить выполненный подход?",
  removeNow: "Удалить",
  cancel: "Оставить",
  errors: {
    weight: "От 0 до 99 999,999. До трёх знаков после запятой.",
    reps: "Целое число от 1 до 9 999.",
    durationSeconds: "От 1 до 86 400 целых секунд.",
    distanceMeters: "От 0,001 до 999 999,999 м. До трёх знаков после запятой.",
    rir: "От 0 до 10 с шагом 0,5.",
    rpe: "От 1 до 10 с шагом 0,5.",
    pauseSeconds: "От 0 до 3 600 целых секунд.",
    requiredWeight: "Укажите вес.",
    result: "Укажите повторения, время или дистанцию.",
    notes: "До 400 символов без служебных знаков.",
    segments: "Для записи нужны от 2 до 12 частей.",
    invalid: "Проверьте параметры подхода.",
  },
};
const en: typeof ru = {
  title: "Set",
  kind: "Set type",
  work: "Working",
  warmup: "Warm-up",
  weight: "Weight",
  reps: "Reps",
  duration: "Time, s",
  distance: "Distance, m",
  more: "More options",
  role: "Set role",
  normal: "Normal",
  side: "Side",
  both: "Both",
  left: "Left",
  right: "Right",
  maximum: "AMRAP · as many reps as possible",
  structure: "Structure",
  regular: "Regular set",
  drop: "Drop set",
  restPause: "Rest-pause",
  myo: "Myo-reps",
  part: "Part",
  pause: "Pause, s",
  add: "Add part",
  removePart: "Remove part",
  partsHint:
    "Enter the pause before each part. Only the individual parts will be saved.",
  singleHint: "Only one set will be saved, without the individual parts.",
  notes: "Set note",
  draft: "Draft",
  done: "Done",
  save: "Save",
  remove: "Delete set",
  confirm: "Delete this completed set?",
  removeNow: "Delete",
  cancel: "Keep",
  errors: {
    weight: "Use 0 to 99,999.999 with up to three decimals.",
    reps: "Enter a whole number from 1 to 9,999.",
    durationSeconds: "Enter 1 to 86,400 whole seconds.",
    distanceMeters: "Use 0.001 to 999,999.999 m with up to three decimals.",
    rir: "Use 0 to 10 in steps of 0.5.",
    rpe: "Use 1 to 10 in steps of 0.5.",
    pauseSeconds: "Enter 0 to 3,600 whole seconds.",
    requiredWeight: "Enter a weight.",
    result: "Enter reps, time or distance.",
    notes: "Use up to 400 characters without control codes.",
    segments: "Enter 2 to 12 parts to complete the set.",
    invalid: "Check the set options.",
  },
};

type InputProps = {
  name: string;
  label: string;
  value: string;
  error?: string;
  decimal?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
};
function Measure({
  name,
  label,
  value,
  error,
  decimal,
  placeholder,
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
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? id : undefined}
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
  index,
  exercise,
  load,
  unit,
  locale,
  theme,
  onClose,
  onRemove,
  onSave,
  busy = false,
}: Props) {
  const t = locale === "ru" ? ru : en;
  const library = libraryText[locale];
  const weightLabel = t.weight + ", " + library[unit];
  const withWeight = load !== "bodyweight";
  const [form, setForm] = useState(() => editSet(set, locale));
  const [more, setMore] = useState(
    () =>
      set.structure !== "regular" ||
      set.role !== "normal" ||
      set.side !== "both" ||
      set.amrap,
  );
  const [attempt, setAttempt] = useState<"draft" | "done" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const editor = useRef<HTMLFormElement>(null);
  const moreId = useId();
  const noteError = useId();
  const regular = form.structure === "regular";
  const validation = attempt && readSet(form, load, attempt === "done");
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
  function save(done: boolean) {
    if (busy || confirm) return;
    const result = readSet(form, load, done);
    if (result.ok) onSave(result.value);
    else {
      setAttempt(done ? "done" : "draft");
      if (result.errors.options) setMore(true);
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
          save(true);
        }}
      >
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
            <div className="se-pair se-key">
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
            </div>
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
            {form.segments.length > 0 && (
              <p className="se-help">{t.singleHint}</p>
            )}
          </>
        ) : (
          <div className="se-parts">
            <strong>{t[form.structure as "drop" | "restPause" | "myo"]}</strong>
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
                  onClick={() =>
                    change({
                      segments: form.segments.filter((_, idx) => idx !== i),
                    })
                  }
                >
                  <X size={17} aria-hidden />
                </Button>
              </fieldset>
            ))}
            {errors.segments && <p role="alert">{error("segments")}</p>}
            {form.segments.length < MAX_PARTS && (
              <Button
                variant="outline"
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
          </div>
        )}
        <div className="se-pair">
          <Measure
            label="RIR"
            name="rir"
            value={form.rir}
            decimal
            placeholder="0–10"
            error={error("rir")}
            onChange={(rir) => change({ rir })}
          />
          <Measure
            label="RPE"
            name="rpe"
            value={form.rpe}
            decimal
            placeholder="1–10"
            error={error("rpe")}
            onChange={(rpe) => change({ rpe })}
          />
        </div>
        <Button
          variant="quiet"
          className="se-more"
          aria-expanded={more}
          aria-controls={moreId}
          onClick={() => setMore(!more)}
        >
          {t.more}
          <ChevronDown size={18} aria-hidden />
        </Button>
        <div id={moreId} hidden={!more}>
          <div className="se-options">
            <label className="field">
              {t.structure}
              <select
                name="structure"
                value={form.structure}
                onChange={(e) => {
                  const structure = e.target.value;
                  change(chooseStructure(form, structure));
                  if (structure !== "regular") focus('[name^="segments.0."]');
                }}
              >
                {(["regular", "drop", "restPause", "myo"] as const).map((s) => (
                  <option key={s} value={s}>
                    {t[s]}
                  </option>
                ))}
              </select>
            </label>
            <Segment
              label={t.role}
              value={form.role}
              options={[
                ["normal", t.normal],
                ["top", "Top set"],
                ["backoff", "Back-off"],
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
          </div>
        </div>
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
                <Button variant="outline" onClick={() => save(false)}>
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
