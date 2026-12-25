"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Plus, Minus, RotateCcw, TrendingUp } from "lucide-react";
import { Segment } from "@enix/ui";
import type { Locale } from "@enix/i18n";
import { Entry } from "./Frame";
import "./trial.css";
const labels = {
  ru: {
    min: "Уменьшить",
    more: "Увеличить",
    weight: "Вес",
    lb: "фунты",
    units: "Единицы для примера",
    reps: "Повторы",
    total: "Объём",
    kg: "кг",
    name: "Жим штанги лёжа",
    save: "Записать подход",
    again: "Повторить пример",
    set: "Подход",
    done: "Объём трёх подходов",
    note: "Пример без сохранения. Значения условны.",
    example: "Двойная прогрессия",
    source:
      "Отдельный пример DP-B по двум условным тренировкам. В плане жима 2 подхода по 6–8 повторов.",
    session: "Тренировка",
    reason:
      "Во всех четырёх подходах получилось по 8 повторов. Правило выбирает ближайший больший вес и возвращает цель к 6 повторам.",
    step: "Шаг в зале",
    next: "Следующая цель",
    private: "Пробные подходы и пример не попадут в дневник.",
  },
  en: {
    min: "Decrease",
    more: "Increase",
    weight: "Weight",
    lb: "lb",
    units: "Sample units",
    reps: "Reps",
    total: "Volume",
    kg: "kg",
    name: "Barbell bench press",
    save: "Log set",
    again: "Try again",
    set: "Set",
    done: "Three-set volume",
    note: "Sample numbers. Nothing is saved.",
    example: "Double progression",
    source:
      "A separate DP-B example with two sample workouts. The bench press plan calls for 2 sets of 6–8 reps.",
    session: "Workout",
    reason:
      "All four sets reached 8 reps. The rule picks the next available weight and resets the target to 6 reps.",
    step: "Gym increment",
    next: "Next target",
    private: "The trial sets and example stay out of your log.",
  },
};

type Unit = "kg" | "lb";
type TrialSet = { weight: number; reps: number };
type Display = { lang: Locale; unit: Unit };
const samples = { kg: { weight: 50, step: 2.5 }, lb: { weight: 110, step: 5 } };

function weightText(value: number, lang: Locale, unit: Unit) {
  return (
    value.toLocaleString(lang) + " " + (unit === "lb" ? "lb" : labels[lang].kg)
  );
}

// A fixed illustration of double progression. It receives no visitor entries.
function Progression({ lang, unit }: Display) {
  const t = labels[lang],
    heading = useId();
  const { weight, step } = samples[unit];
  return (
    <section
      className="try-progression"
      data-try-progression
      aria-labelledby={heading}
    >
      <h4 id={heading}>
        <TrendingUp size={21} />
        {t.example}
      </h4>
      <p data-try-source>{t.source}</p>
      <ol className="try-sessions">
        {[1, 2].map((session) => (
          <li key={session} data-try-session={session}>
            <span>
              {t.session} {session}
            </span>
            <strong>{weightText(weight, lang, unit)} · 2 × 8</strong>
          </li>
        ))}
      </ol>
      <p>{t.reason}</p>
      <div className="try-target">
        <div>
          <span>{t.next}</span>
          <strong data-try-target>
            {weightText(weight + step, lang, unit)} · 2 × 6
          </strong>
        </div>
        <div>
          <span>{t.step}</span>
          <strong data-try-step>+{weightText(step, lang, unit)}</strong>
        </div>
      </div>
    </section>
  );
}

export function TrialSummary({
  lang,
  unit,
  sets,
}: Display & { sets: readonly TrialSet[] }) {
  const t = labels[lang];
  const done = sets.length === 3;
  const volume = sets.reduce((sum, s) => sum + s.reps * s.weight, 0);
  return (
    <>
      <p role="status" className="try-total">
        {done ? t.done : t.total}
        <strong data-volume>{weightText(volume, lang, unit)}</strong>
      </p>
      {done && (
        <>
          <Progression {...{ lang, unit }} />
          <Entry action="plan" />
        </>
      )}
    </>
  );
}

export function Trial({ lang }: { lang: Locale }) {
  const [unit, switchUnit] = useState<Unit>("kg");
  const metric = unit === "kg";
  const t = labels[lang],
    [weight, setWeight] = useState(60),
    [reps, setReps] = useState(8);
  const [sets, save] = useState<TrialSet[]>([]);
  const fmt = (n: number) =>
    n.toLocaleString(lang === "ru" ? "ru-RU" : "en-US");
  const done = sets.length === 3;
  const heading = useRef<HTMLHeadingElement>(null);
  const wasDone = useRef(false);
  useEffect(() => {
    if (wasDone.current === done) return;
    wasDone.current = done;
    heading.current?.focus({ preventScroll: true });
    heading.current
      ?.closest("[data-trial]")
      ?.scrollIntoView({ block: "nearest" });
  }, [done]);
  function counter(
    label: string,
    value: number,
    update: (value: number) => void,
    step: number,
    max: number,
  ) {
    return (
      <div className="try-input">
        <span>{label}</span>
        <div>
          <button
            aria-label={t.min + " · " + label}
            disabled={value <= step}
            onClick={() => update(value - step)}
          >
            <Minus size={16} />
          </button>
          <strong aria-live="polite">{fmt(value)}</strong>
          <button
            aria-label={t.more + " · " + label}
            disabled={value >= max}
            onClick={() => update(value + step)}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="try-box panel" data-trial data-finished={done}>
      <div className="try-heading">
        <h3 ref={heading} tabIndex={-1} data-try-result={done || undefined}>
          {t.name}
        </h3>
        <span>{sets.length} / 3</span>
      </div>
      {!done && (
        <Segment
          label={t.units}
          value={unit}
          options={[
            ["kg", t.kg],
            ["lb", t.lb],
          ]}
          disabled={sets.length > 0}
          choose={(next) => {
            if (unit !== next) {
              switchUnit(next);
              setWeight(next === "kg" ? 60 : 135);
            }
          }}
        />
      )}
      <div className="try-sets">
        {[0, 1, 2].map((i) => {
          const entry = sets[i];
          return (
            <div
              key={i}
              data-completed={!!entry}
              aria-current={i === sets.length ? "step" : undefined}
            >
              <span>
                {entry && <Check size={16} />}
                {t.set} {i + 1}
              </span>
              <b>{entry ? fmt(entry.weight) + " × " + entry.reps : "—"}</b>
            </div>
          );
        })}
      </div>
      {!done && (
        <div className="try-fields">
          {counter(
            t.weight,
            weight,
            setWeight,
            metric ? 2.5 : 5,
            metric ? 150 : 330,
          )}
          {counter(t.reps, reps, setReps, 1, 30)}
        </div>
      )}
      <TrialSummary {...{ lang, unit, sets }} />
      <button
        className={done ? "btn quiet try-again" : "btn primary"}
        data-try-save
        onClick={() => {
          if (done) {
            save([]);
            setWeight(metric ? 60 : 135);
            setReps(8);
          } else save([...sets, { weight, reps }]);
        }}
      >
        {done ? <RotateCcw size={19} /> : <Check size={20} />}
        {done ? t.again : t.save}
      </button>
      <small>{done ? t.private : t.note}</small>
    </div>
  );
}
