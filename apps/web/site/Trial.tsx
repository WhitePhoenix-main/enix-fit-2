"use client";
import { useState } from "react";
import { Check, Plus, Minus, RotateCcw } from "lucide-react";
import { Segment } from "@enix/ui";
import type { Locale } from "@enix/i18n";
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
    done: "Выполнено",
    note: "Пример без сохранения. Значения условны.",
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
    done: "Complete",
    note: "Sample numbers. Nothing is saved.",
  },
};
export function Trial({ lang }: { lang: Locale }) {
  const [unit, switchUnit] = useState<"kg" | "lb">("kg");
  const metric = unit === "kg";
  const t = labels[lang],
    [weight, setWeight] = useState(60),
    [reps, setReps] = useState(8);
  const [sets, save] = useState<{ weight: number; reps: number }[]>([]);
  const fmt = (n: number) =>
    n.toLocaleString(lang === "ru" ? "ru-RU" : "en-US");
  const done = sets.length === 3;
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
    <div className="try-box panel" data-trial>
      <div className="try-heading">
        <h3>{t.name}</h3>
        <span>{sets.length} / 3</span>
      </div>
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
      <p role="status">
        {done ? t.done + " · " : ""}
        {t.total}
        <strong data-volume>
          {fmt(sets.reduce((sum, s) => sum + s.reps * s.weight, 0))}{" "}
          {unit === "lb" ? "lb" : t.kg}
        </strong>
      </p>
      <button
        className="btn primary"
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
      <small>{t.note}</small>
    </div>
  );
}
