import { Check, CheckCheck, Pencil, RotateCcw } from "lucide-react";
import { workoutText, type Locale, type WorkoutText } from "@enix/i18n";
import type { WorkoutSet } from "@enix/api-client";
import { asClock } from "./model";
import { canMarkDone } from "./setForm";

function measure(
  set: WorkoutSet,
  unit: string,
  t: WorkoutText,
  locale: string,
) {
  const number = (n: number) =>
    n.toLocaleString(locale, { maximumFractionDigits: 3, useGrouping: false });
  const weight = unit === "kg" ? t.kg : t.lb;
  if (set.segments.length)
    return (
      set.segments
        .map((s) => (s.weight !== null ? number(s.weight) + "×" : "") + s.reps)
        .join(" + ") + (set.segments[0]?.weight != null ? " " + weight : "")
    );
  return (
    [
      set.weight !== null ? number(set.weight) + " " + weight : "",
      set.reps !== null
        ? set.weight === null
          ? set.reps + " " + t.reps
          : "× " + set.reps
        : "",
      set.durationSeconds !== null ? asClock(set.durationSeconds * 1000) : "",
      set.distanceMeters !== null
        ? number(set.distanceMeters) + " " + t.meters
        : "",
    ]
      .filter(Boolean)
      .join(" ") || "—"
  );
}

function tags(s: WorkoutSet, t: WorkoutText, locale: string) {
  return [
    s.kind === "warmup" && t.warmup,
    s.role === "top" && t.top,
    s.role === "backoff" && t.backoff,
    s.amrap && "AMRAP",
    s.side === "right" && t.right,
    s.side === "left" && t.leftSide,
    s.structure === "drop" && t.drop,
    s.structure === "restPause" && t.restPause,
    s.structure === "myo" && t.myo,
    s.rir !== null && "RIR " + s.rir.toLocaleString(locale),
    s.rpe !== null && "RPE " + s.rpe.toLocaleString(locale),
  ]
    .filter(Boolean)
    .join(" · ");
}

type Props = {
  sets: WorkoutSet[];
  prior: (WorkoutSet | undefined)[];
  load: string;
  unit: string;
  locale: Locale;
  disabled: boolean;
  revision: boolean;
  edit: (set: WorkoutSet) => void;
  undo: (set: WorkoutSet) => void;
  log: (set: WorkoutSet) => void;
};

export function SetRows({
  sets,
  prior,
  load,
  unit,
  locale,
  disabled,
  revision,
  edit,
  undo,
  log,
}: Props) {
  const t = workoutText[locale];
  const next = sets.findIndex((s) => !s.done && !s.skipped);
  return (
    <>
      <div className="set-labels" aria-hidden="true">
        <span>№</span>
        <span>{t.previous}</span>
        <span>{t.load}</span>
        <Check size={15} />
      </div>
      {sets.map((set, index) => {
        const last = prior[index];
        const attributes = tags(set, t, locale);
        const value = measure(set, unit, t, locale);
        const state = set.done
          ? "done"
          : revision || set.skipped
            ? "skipped"
            : index === next
              ? "current"
              : "future";
        const skipped = state === "skipped";
        const current = state === "current";
        const ready = canMarkDone(set, load);
        const action = set.done
          ? t.undo
          : skipped && !revision
            ? t.restoreSet
            : ready
              ? t.complete
              : t.edit + " · " + t.set;
        const previous = last ? measure(last, unit, t, locale) : "—";

        function check() {
          if (set.done) return undo(set);
          if (skipped && !revision) return log(set);
          if (ready) return log({ ...set, done: true });
          edit(set);
        }
        return (
          <div
            className="working-set"
            key={set.id}
            data-done={set.done}
            data-next={current}
            data-state={state}
          >
            <button
              type="button"
              disabled={disabled}
              className="edit-line"
              onClick={() => edit(set)}
              aria-current={current ? "step" : undefined}
            >
              <span className="sr-only">
                {t.edit} · {t.set}{" "}
              </span>
              <b>
                {index + 1}
                <span className="sr-only"> · {t.previous} </span>
              </b>
              <span data-previous>{previous}</span>
              <span className="line-value">
                <span className="sr-only"> · {t.load} </span>
                <strong>{value === "—" ? t.edit : value}</strong>
                {!current && !skipped && (
                  <span className="sr-only"> · {t[state]}</span>
                )}
                {(current || skipped) && (
                  <em>
                    {current && <Pencil size={11} />} {t[state]}
                  </em>
                )}
              </span>
              {attributes && <small>{attributes}</small>}
            </button>
            <button
              type="button"
              className="check-line"
              disabled={disabled}
              aria-label={action + " " + (index + 1)}
              onClick={check}
            >
              {set.done ? (
                <CheckCheck size={22} />
              ) : skipped && !revision ? (
                <RotateCcw size={19} />
              ) : !ready ? (
                <Pencil size={18} />
              ) : current || revision ? (
                <Check size={22} />
              ) : null}
            </button>
          </div>
        );
      })}
    </>
  );
}
