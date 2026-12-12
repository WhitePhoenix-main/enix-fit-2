import { useState } from "react";
import {
  Check,
  CheckCheck,
  ChevronRight,
  Clock3,
  Dumbbell,
  Pause,
  Pencil,
  Play,
  Timer,
  Trophy,
} from "lucide-react";
import { Button, Field, Panel } from "@enix/ui";
import { copy, toDisplayWeight } from "@enix/i18n";
import {
  asKg,
  changeSet,
  duration,
  exercises,
  navigate,
  restart,
  setCount,
  update,
  useDemo,
  weight,
} from "./demo";
import { Sheet } from "./shell";
import { Dial } from "./overview";

function Editor({ position, close }: { position: number; close: () => void }) {
  const { lang, unit, sets, index } = useDemo();
  const t = copy[lang];
  const set = sets[index]![position]!;
  const [load, setLoad] = useState(String(toDisplayWeight(set.kg, unit)));
  const [reps, setReps] = useState(String(set.reps));
  const [error, warn] = useState(false);
  return (
    <Sheet title={t.edit + " " + (position + 1)} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const number = Number(load.replace(",", "."));
          if (
            !/^\d+([.,]\d+)?$/.test(load) ||
            number > 999 ||
            !/^\d+$/.test(reps) ||
            Number(reps) < 1 ||
            Number(reps) > 999
          ) {
            warn(true);
            return;
          }
          const kg =
            number === toDisplayWeight(set.kg, unit)
              ? set.kg
              : asKg(number, unit);
          changeSet(position, { kg, reps: Number(reps) });
          close();
        }}
      >
        <Field
          label={t.load + ", " + t[unit]}
          inputMode="decimal"
          value={load}
          onChange={(e) => setLoad(e.target.value)}
        />
        <Field
          label={t.reps}
          inputMode="numeric"
          value={reps}
          onChange={(e) => setReps(e.target.value)}
        />
        {error && <p role="alert">{t.missing}</p>}
        <Button type="submit">{t.save}</Button>
      </form>
    </Sheet>
  );
}
export function Workout() {
  const { lang, unit, sets, index, elapsed, rest, paused, finished, concept } =
    useDemo();
  const t = copy[lang];
  const [editing, edit] = useState<number | null>(null);
  const [confirm, ask] = useState(false);
  const movement = exercises[index]!;
  const current = sets[index]!;
  const completed = sets.flat().filter((x) => x.done).length;
  const active = current.findIndex((x) => !x.done);
  const next = sets.findIndex(
    (list, i) => i !== index && list.some((x) => !x.done),
  );
  if (finished)
    return (
      <Panel className="ending">
        <Trophy size={42} />
        <h1>{t.ended}</h1>
        <p>
          {duration(elapsed)} · {completed} {t.of} {setCount} {t.sets}
        </p>
        <p>{t.summary}</p>
        <Button onClick={restart}>{t.again}</Button>
        <Button variant="outline" onClick={() => navigate("home")}>
          {t.home}
        </Button>
      </Panel>
    );
  return (
    <>
      <div className="heading session-heading">
        <div>
          <p>
            {t.training} · {completed}/{setCount} {t.sets}
          </p>
          <h1>{t.upper}</h1>
        </div>
        <div className="session-time">
          <Clock3 size={18} />
          <b>{duration(elapsed)}</b>
          <button
            className="icon"
            aria-label={paused ? t.play : t.pause}
            onClick={() => update({ paused: !paused })}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>
          <Button variant="outline" onClick={() => ask(true)}>
            {t.finish}
          </Button>
        </div>
      </div>
      <div className="training-grid">
        <div className="exercise">
          <Panel>
            <div className="row exercise-title">
              <div>
                <p className="eyebrow">
                  {t.exercise} {index + 1} {t.of} {exercises.length}
                </p>
                <h2>{t[movement.id]}</h2>
              </div>
              {concept === "pulse" ? (
                <Dial
                  count={current.filter((s) => s.done).length}
                  total={current.length}
                />
              ) : concept === "tempo" ? (
                <span className="ordinal">
                  {String(index + 1).padStart(2, "0")}
                </span>
              ) : (
                <Dumbbell size={25} />
              )}
            </div>
            <div className="set-row columns">
              <span>{t.set}</span>
              <span>{t.previous}</span>
              <span>{t[unit]}</span>
              <span>{t.reps}</span>
              <span>{t.done}</span>
            </div>
            {current.map((set, i) => (
              <div
                className={
                  "set-row " +
                  (set.done ? "logged" : active === i ? "current" : "")
                }
                key={i}
              >
                <span>{i + 1}</span>
                <small>
                  {weight(movement.weight, unit, lang)} × {movement.reps}
                </small>
                <button
                  className="set-values"
                  disabled={paused}
                  onClick={() => edit(i)}
                >
                  <span className="sr-only">
                    {t.edit + " " + (i + 1) + ", "}
                  </span>
                  <strong>{weight(set.kg, unit, lang)}</strong>
                  <span className="sr-only">{" " + t[unit] + " × "}</span>
                  <strong>{set.reps}</strong>
                  {active === i && <Pencil size={12} />}
                </button>
                <button
                  className="tick"
                  data-set={i + 1}
                  disabled={paused}
                  aria-label={(set.done ? t.remove : t.mark) + " " + (i + 1)}
                  aria-pressed={set.done}
                  onClick={() => changeSet(i, { done: !set.done })}
                >
                  {set.done ? (
                    <CheckCheck size={20} />
                  ) : active === i ? (
                    <Check size={20} strokeWidth={2.6} />
                  ) : null}
                </button>
              </div>
            ))}
            {paused ? (
              <Button
                className="continue"
                onClick={() => update({ paused: false })}
              >
                <Play size={16} />
                {t.play}
              </Button>
            ) : (
              active < 0 && (
                <Button
                  className="continue"
                  onClick={() =>
                    next < 0 ? ask(true) : update({ index: next })
                  }
                >
                  {next < 0
                    ? t.finish
                    : t.next + " · " + t[exercises[next]!.id]}
                  <ChevronRight size={16} />
                </Button>
              )
            )}
          </Panel>
          <Panel className="timer">
            <div className="row">
              <Timer size={23} />
              <div>
                <small>{paused ? t.pause : t.rest}</small>
                <strong>{duration(rest)}</strong>
              </div>
              <Button
                variant="outline"
                disabled={paused}
                aria-label={"+15 · " + t.add}
                onClick={() => update({ rest: rest + 15 })}
              >
                +15
              </Button>
              <Button
                variant="quiet"
                disabled={paused || !rest}
                onClick={() => update({ rest: 0 })}
              >
                {t.skip}
              </Button>
            </div>
            <div className="track">
              <div style={{ width: Math.min(100, (rest / 120) * 100) + "%" }} />
            </div>
          </Panel>
        </div>
        <Panel className="lineup">
          <div className="row">
            <h2>{t.plan}</h2>
            <span className="small">
              {completed}/{setCount}
            </span>
          </div>
          {concept === "pulse" && <Dial count={completed} total={setCount} />}
          {exercises.map((x, i) => (
            <button
              key={x.id}
              aria-current={index === i ? "step" : undefined}
              onClick={() => update({ index: i })}
            >
              <span>
                {sets[i]!.every((set) => set.done) ? (
                  <Check size={16} />
                ) : (
                  String(i + 1).padStart(2, "0")
                )}
              </span>
              <b>{t[x.id]}</b>
              <span>
                {sets[i]!.filter((set) => set.done).length}/{x.count}
              </span>
            </button>
          ))}
        </Panel>
      </div>
      {editing !== null && (
        <Editor position={editing} close={() => edit(null)} />
      )}
      {confirm && (
        <Sheet title={t.finishQ} close={() => ask(false)}>
          <p>
            {t.completed} · {completed} / {setCount}
          </p>
          <p>{t.summary}</p>
          <Button
            onClick={() => {
              ask(false);
              update({ finished: true });
            }}
          >
            {t.finish}
          </Button>
          <Button variant="outline" onClick={() => ask(false)}>
            {t.cancel}
          </Button>
        </Sheet>
      )}
    </>
  );
}
