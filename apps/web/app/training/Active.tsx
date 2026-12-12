import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCheck,
  Clock3,
  Ellipsis,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Timer,
} from "lucide-react";
import { Button, Field, Notice, Panel, Sheet } from "@enix/ui";
import {
  libraryText,
  workoutText,
  programText,
  reportText,
  type WorkoutText,
} from "@enix/i18n";
import { PlanStamp, Targets } from "../programs/Targets";
import type {
  Exercise,
  Profile,
  WorkoutCommand,
  WorkoutData,
  WorkoutEntry,
  WorkoutSession,
  WorkoutSet,
} from "@enix/api-client";
import {
  asClock,
  asDraft,
  command,
  elapsed,
  freshEntry,
  freshSet,
  moveEntry,
  previous,
  rest,
  restTime,
  stats,
  switchClock,
  updateEntry,
  type Action,
} from "./model";
import { canMarkDone } from "./setForm";
import { SetEditor } from "./SetEditor";
import { Picker } from "./Picker";

type Props = {
  profile: Profile;
  session: WorkoutSession;
  history: WorkoutSession[];
  busy: boolean;
  queued: boolean;
  blocked: boolean;
  send: (cmd: WorkoutCommand) => Promise<WorkoutSession | undefined>;
  onClose: () => void;
};
type View =
  | "add"
  | "set"
  | "undo"
  | "options"
  | "remove"
  | "replace"
  | "replaceTitle"
  | "alternative"
  | "settings"
  | "finishTitle"
  | "discardTitle";
type Dialog = {
  view: View;
  recovery?: number;
  set?: WorkoutSet;
  replacement?: Exercise;
};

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

function TimerBar({
  session,
  t,
  blocked,
  save,
}: {
  session: WorkoutSession;
  t: WorkoutText;
  blocked: boolean;
  save: (data: WorkoutData, action?: Action) => void;
}) {
  const [now, tick] = useState(Date.now);
  const paused = session.status === "paused";
  const { data } = session;
  useEffect(() => {
    tick(Date.now());
    if (paused) return;
    const refresh = () => tick(Date.now());
    const timer = setInterval(refresh, 500);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [paused, session.revision]);
  const remaining = restTime(data, now);
  return (
    <div className="work-clock">
      <div>
        <Clock3 size={20} />
        <span data-elapsed>{asClock(elapsed(session, now))}</span>
      </div>
      <Button
        variant="outline"
        disabled={blocked}
        data-pause
        onClick={() => save(switchClock(session), paused ? "resume" : "pause")}
      >
        {paused ? <Play size={16} /> : <Pause size={16} />}
        {paused ? t.resume : t.pause}
      </Button>
      {remaining > 0 && (
        <div className="rest-clock">
          <Timer size={19} />
          <span>{t.rest}</span>
          <b data-rest>{asClock(remaining, true)}</b>
          <button
            type="button"
            disabled={blocked || paused}
            aria-label={"+15 " + t.seconds + " · " + t.plus}
            onClick={() => save(rest(data, restTime(data, Date.now()) + 15000))}
          >
            +15 {t.seconds}
          </button>
          <button
            type="button"
            disabled={blocked || paused}
            onClick={() => save(rest(data, 0))}
          >
            {t.skip}
          </button>
        </div>
      )}
    </div>
  );
}

export function Active({
  session,
  history,
  profile,
  busy,
  queued,
  blocked,
  send,
  onClose,
}: Props) {
  const { data, unit, snapshots } = session;
  const { locale, theme } = profile;
  const t = workoutText[locale];
  const lib = libraryText[locale];
  const [sheetState, show] = useState<{
    revision: number;
    dialog: Dialog;
  } | null>(null);
  const stale = sheetState !== null && sheetState.revision !== session.revision;
  const dialog = stale ? null : sheetState?.dialog;
  function open(next: Dialog | null) {
    show(next ? { revision: session.revision, dialog: next } : null);
  }
  const [selected, select] = useState(data.entries[0]?.id);
  const [warning, warn] = useState("");
  const paused = session.status === "paused";
  const revision = session.status === "completed";
  const disabled = blocked || paused;
  const { done, count, left } = stats(data);
  const entries = data.entries;
  const chosen = entries.find((e) => e.id === selected) ?? entries[0];
  const snapshot = (entry: WorkoutEntry) =>
    snapshots.find((s) => s.entryId === entry.id);
  const info = chosen && snapshot(chosen);
  const planItem = session.plan?.day.items.find(
    (item) => item.id === chosen?.id,
  );
  const target =
    planItem?.exerciseId === chosen?.exerciseId ? planItem : undefined;
  const planLabels = programText[locale];
  const name = info?.[locale] ?? "";
  const activeIndex = entries.findIndex((e) => e.id === chosen?.id);
  const groupSize = chosen?.group
    ? entries.filter((e) => e.group === chosen.group).length
    : 0;
  const prior = chosen
    ? previous(
        history.filter((s) => s.id !== session.id),
        chosen.exerciseId,
        unit,
      )
    : [];
  const sheet = { locale, theme, label: lib.close, onClose: () => open(null) };
  const currentSet = dialog?.set;
  const setIndex = chosen?.sets.findIndex((s) => s.id === currentSet?.id) ?? -1;

  async function save(
    next: WorkoutData,
    action: Action = revision ? "revise" : "save",
    nextEntry?: string,
  ) {
    if (blocked) return;
    if (revision && !stats(next).done) {
      warn(t.mustDo);
      open(null);
      return;
    }
    open(null);
    warn("");
    const result = await send(command(profile, action, next, session));
    if (result && nextEntry) focusEntry(nextEntry);
  }
  function focusEntry(id: string) {
    select(id);
    if (window.matchMedia("(max-width:739px)").matches)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(".set-board")
          ?.scrollIntoView({ block: "start" }),
      );
  }
  function updateSets(
    entry: WorkoutEntry,
    sets: WorkoutSet[],
    startRest = false,
  ) {
    const next = updateEntry(data, { ...entry, sets });
    const seconds =
      session.plan?.day.items.find((item) => item.id === entry.id)
        ?.restSeconds ?? 90;
    void save(startRest && !revision ? rest(next, seconds * 1000) : next);
  }
  function log(entry: WorkoutEntry, set: WorkoutSet) {
    const changed = entry.sets.map((row) => (row.id === set.id ? set : row));
    updateSets(
      entry,
      changed,
      set.done && !entry.sets.find((row) => row.id === set.id)?.done,
    );
  }
  function addRow(entry: WorkoutEntry) {
    const previousSet = entry.sets.at(-1);
    const hint = prior[entry.sets.length] ?? previousSet;
    updateSets(entry, [...entry.sets, hint ? asDraft(hint) : freshSet()]);
  }
  function addExercise(exercise: Exercise, replace = false) {
    const entry = freshEntry(
      exercise,
      history.filter((s) => s.id !== session.id),
      unit,
    );
    const next =
      replace && chosen
        ? entries.map((e) =>
            e === chosen ? { ...entry, group: chosen.group } : e,
          )
        : [...entries, entry];
    void save({ ...data, entries: next }, undefined, entry.id);
  }
  function confirm() {
    if (dialog?.view === "alternative" && chosen && target?.alternativeId) {
      const sets = target.sets.map((goal) => ({
        ...freshSet(),
        id: goal.id,
        kind: goal.kind,
        reps: goal.repsMin,
      }));
      const entry = {
        ...chosen,
        exerciseId: target.alternativeId,
        sets,
        notes: "",
      };
      void save(rest(updateEntry(data, entry), 0));
      return;
    }
    if (dialog?.view === "finishTitle")
      void save(
        rest(
          {
            ...data,
            ...(dialog.recovery ? { recovery: dialog.recovery } : {}),
          },
          0,
        ),
        "finish",
      );
    else if (dialog?.view === "discardTitle")
      void save(rest(data, 0), "discard");
    else if (dialog?.view === "remove" && chosen) {
      const restEntries = entries.filter((e) => e.id !== chosen.id);
      void save(
        { ...data, entries: restEntries },
        undefined,
        restEntries[0]?.id,
      );
    } else if (dialog?.view === "replaceTitle" && dialog.replacement)
      addExercise(dialog.replacement, true);
    else if (dialog?.view === "undo" && chosen && currentSet) {
      const updated = updateEntry(data, {
        ...chosen,
        sets: chosen.sets.map((s) =>
          s.id === currentSet.id ? { ...s, done: false } : s,
        ),
      });
      void save(rest(updated, 0));
    }
  }
  const confirmation =
    dialog?.view === "alternative"
      ? [
          planLabels.chooseAlternative,
          planLabels.replacement,
          planLabels.confirm,
        ]
      : dialog?.view === "finishTitle"
        ? [t.finishTitle, t.finishHint, t.finish]
        : dialog?.view === "discardTitle"
          ? [t.discardTitle, t.discardHint, t.discardYes]
          : dialog?.view === "remove"
            ? [t.removeTitle, t.removeHint, t.remove]
            : dialog?.view === "replaceTitle"
              ? [t.replaceTitle, t.replaceHint, t.replace]
              : dialog?.view === "undo"
                ? [t.undoTitle, t.undoHint, t.undo]
                : null;
  const nextDraft = chosen?.sets.findIndex((s) => !s.done);
  return (
    <div className="active-session" data-session={session.status}>
      <PlanStamp session={session} locale={locale} />
      <div className="work-controls">
        {!revision ? (
          <TimerBar
            session={session}
            blocked={blocked}
            t={t}
            save={(d, a) => void save(d, a)}
          />
        ) : (
          <p>{t.editing}</p>
        )}
        <button
          type="button"
          aria-label={t.settings}
          disabled={disabled}
          onClick={() => open({ view: "settings" })}
        >
          <Settings2 size={20} />
        </button>
        {revision ? (
          <Button onClick={onClose} disabled={busy}>
            {t.closeEdit}
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={blocked}
            data-finish
            onClick={() => open({ view: "finishTitle" })}
          >
            {t.finish}
          </Button>
        )}
      </div>
      <div className="record-status">
        <span>
          {t.done} · {done} / {count}
        </span>
        <span role="status">
          {busy ? (
            t.pending
          ) : paused ? (
            t.paused
          ) : !blocked ? (
            <>
              <Check size={15} />
              {queued ? t.local : t.saved}
            </>
          ) : null}
        </span>
      </div>
      {paused && <Notice kind="empty">{t.pausedInfo}</Notice>}
      {(warning || stale) && (
        <Notice kind="error">{stale ? t.conflict : warning}</Notice>
      )}
      <div className="work-columns">
        <Panel className="exercise-stack">
          <h2>{lib.title}</h2>
          <div className="exercise-order">
            {entries.map((e, i) => (
              <button
                type="button"
                key={e.id}
                aria-pressed={e.id === chosen?.id}
                onClick={() => {
                  focusEntry(e.id);
                  warn("");
                }}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                <span>
                  {snapshot(e)?.[locale]}
                  {e.group > 0 && (
                    <small>
                      {t.groupNumber} {e.group}
                    </small>
                  )}
                </span>
                <b>
                  {e.sets.filter((s) => s.done).length}/{e.sets.length}
                </b>
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            data-add-exercise
            disabled={disabled || entries.length >= 50 || count >= 300}
            onClick={() => open({ view: "add" })}
          >
            <Plus size={18} />
            {t.add}
          </Button>
        </Panel>
        {chosen && info ? (
          <Panel className="set-board">
            <div className="exercise-name">
              <h2>{name}</h2>
              <button
                type="button"
                disabled={disabled}
                aria-label={t.options}
                onClick={() => open({ view: "options" })}
              >
                <Ellipsis size={22} />
              </button>
            </div>
            <p className="weight-rule">
              {lib.loads[info.load as keyof typeof lib.loads]}
              {groupSize > 0 &&
                " · " +
                  (groupSize === 2
                    ? t.pair
                    : groupSize > 2
                      ? t.giant
                      : t.groupNumber) +
                  " " +
                  chosen.group}
            </p>
            {chosen.notes && <p className="entry-notes">{chosen.notes}</p>}
            {target && (
              <Targets
                item={target}
                session={session}
                locale={locale}
                blocked={disabled}
                replace={
                  target.alternativeId
                    ? () => open({ view: "alternative" })
                    : undefined
                }
              />
            )}
            <div className="set-labels">
              <span>№</span>
              <span>{t.previous}</span>
              <span>{t.load}</span>
              <Check size={15} />
            </div>
            {chosen.sets.map((set, index) => {
              const last = prior[index];
              const attributes = tags(set, t, locale);
              const value = measure(set, unit, t, locale);
              return (
                <div
                  className="working-set"
                  data-done={set.done}
                  data-next={nextDraft === index && !revision}
                  key={set.id}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    className="edit-line"
                    onClick={() => open({ view: "set", set })}
                  >
                    <span className="sr-only">
                      {t.edit} · {t.set} {index + 1} ·{" "}
                    </span>
                    <b>{index + 1}</b>
                    <span>{last ? measure(last, unit, t, locale) : "—"}</span>
                    <strong>{value === "—" ? t.edit : value}</strong>
                    {attributes && <small>{attributes}</small>}
                  </button>
                  <button
                    type="button"
                    className="check-line"
                    disabled={disabled}
                    aria-label={
                      (set.done ? t.undo : t.complete) + " " + (index + 1)
                    }
                    onClick={() => {
                      if (set.done) open({ view: "undo", set });
                      else if (canMarkDone(set, info.load))
                        log(chosen, { ...set, done: true });
                      else open({ view: "set", set });
                    }}
                  >
                    {set.done ? <CheckCheck size={21} /> : <Check size={21} />}
                  </button>
                </div>
              );
            })}
            <Button
              className="new-set"
              variant="outline"
              data-add-set
              disabled={disabled || chosen.sets.length >= 50 || count >= 300}
              onClick={() => addRow(chosen)}
            >
              <Plus size={18} />
              {t.newSet}
            </Button>
            {(count >= 300 || chosen.sets.length >= 50) && <p>{t.limit}</p>}
          </Panel>
        ) : (
          <Panel className="waiting-sets">
            <h2>{t.first}</h2>
            <p>{t.firstInfo}</p>
          </Panel>
        )}
      </div>
      {data.notes && (
        <div className="session-notes">
          <b>{t.note}</b>
          <p>{data.notes}</p>
        </div>
      )}
      {!revision && (
        <button
          type="button"
          className="work-discard"
          disabled={blocked}
          onClick={() => open({ view: "discardTitle" })}
        >
          <RotateCcw size={15} />
          {t.discard}
        </button>
      )}
      {dialog?.view === "set" && currentSet && chosen && info && (
        <SetEditor
          set={currentSet}
          index={setIndex + 1}
          exercise={name}
          load={info.load}
          unit={unit === "lb" ? "lb" : "kg"}
          theme={theme}
          locale={locale}
          onSave={(value) => log(chosen, value)}
          onRemove={() =>
            updateSets(
              chosen,
              chosen.sets.filter((s) => s.id !== currentSet.id),
            )
          }
          onClose={sheet.onClose}
        />
      )}
      {(dialog?.view === "add" || dialog?.view === "replace") && (
        <Sheet {...sheet} title={t.choose}>
          <Picker
            profile={profile}
            choose={(e) =>
              dialog.view === "add"
                ? addExercise(e)
                : open({ view: "replaceTitle", replacement: e })
            }
          />
        </Sheet>
      )}
      {dialog?.view === "settings" && (
        <Sheet {...sheet} title={t.settings}>
          <form
            className="work-sheet"
            onSubmit={(event) => {
              event.preventDefault();
              const f = new FormData(event.currentTarget);
              void save({
                ...data,
                title: String(f.get("title")).trim(),
                notes: String(f.get("notes")).trim(),
                ...(revision
                  ? { recovery: Number(f.get("recovery")) || null }
                  : {}),
              });
            }}
          >
            <Field
              name="title"
              label={t.title}
              maxLength={100}
              defaultValue={data.title}
              required
              pattern={".*\\S.*"}
            />
            <label className="field">
              {t.note}
              <textarea
                rows={4}
                maxLength={2000}
                name="notes"
                defaultValue={data.notes}
              />
            </label>
            {revision && (
              <Recovery locale={locale} value={data.recovery ?? undefined} />
            )}
            {!revision && !session.plan && <p>{t.restDefault}</p>}
            <Button type="submit" disabled={disabled}>
              {t.save}
            </Button>
          </form>
        </Sheet>
      )}
      {dialog?.view === "options" && chosen && (
        <Sheet {...sheet} title={t.options}>
          <form
            className="work-sheet"
            onSubmit={(event) => {
              event.preventDefault();
              const f = new FormData(event.currentTarget);
              void save(
                updateEntry(data, {
                  ...chosen,
                  group: Number(f.get("group")),
                  notes: String(f.get("notes")).trim(),
                }),
              );
            }}
          >
            <h3>{name}</h3>
            <div className="move-entry">
              <Button
                variant="outline"
                disabled={activeIndex <= 0 || disabled}
                onClick={() =>
                  void save({
                    ...data,
                    entries: moveEntry(entries, chosen.id, -1),
                  })
                }
              >
                <ArrowUp size={17} />
                {t.up}
              </Button>
              <Button
                variant="outline"
                disabled={activeIndex >= entries.length - 1 || disabled}
                onClick={() =>
                  void save({
                    ...data,
                    entries: moveEntry(entries, chosen.id, 1),
                  })
                }
              >
                <ArrowDown size={17} />
                {t.down}
              </Button>
            </div>
            <label className="field">
              {t.group}
              <select name="group" defaultValue={chosen.group}>
                <option value="0">{t.single}</option>
                {Array.from({ length: 50 }, (_, i) => (
                  <option value={i + 1} key={i}>
                    {t.groupNumber} {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <p>{t.groupHint}</p>
            <label className="field">
              {t.note}
              <textarea
                rows={2}
                name="notes"
                maxLength={600}
                defaultValue={chosen.notes}
              />
            </label>
            <Button type="submit" disabled={disabled}>
              {t.save}
            </Button>
            <div className="move-entry">
              <Button
                variant="outline"
                onClick={() => open({ view: "replace" })}
              >
                {t.replace}
              </Button>
              <Button variant="quiet" onClick={() => open({ view: "remove" })}>
                {t.remove}
              </Button>
            </div>
          </form>
        </Sheet>
      )}
      {confirmation && (
        <Sheet {...sheet} title={confirmation[0]!}>
          <div className="work-sheet">
            {dialog?.view === "finishTitle" && (
              <h3>
                {t.done} · {done} / {count}
                <br />
                {t.left} · {left}
              </h3>
            )}
            <p>
              {dialog?.view === "finishTitle" && !done
                ? t.mustDo
                : confirmation[1]}
            </p>
            {dialog?.view === "finishTitle" && !!done && (
              <Recovery
                locale={locale}
                value={dialog.recovery}
                change={(recovery) => open({ view: "finishTitle", recovery })}
              />
            )}
            <Button
              data-confirm
              disabled={blocked || (!done && dialog?.view === "finishTitle")}
              onClick={confirm}
            >
              {confirmation[2]}
            </Button>
            <Button variant="quiet" onClick={sheet.onClose}>
              {t.cancel}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Recovery({
  locale,
  value,
  change,
}: {
  locale: "ru" | "en";
  value?: number;
  change?: (score: number | undefined) => void;
}) {
  const t = reportText[locale];
  return (
    <label className="field">
      {t.recovery} · {t.optional}
      <select
        name="recovery"
        data-recovery
        defaultValue={value ?? ""}
        onChange={(event) => change?.(Number(event.target.value) || undefined)}
      >
        <option value="">{t.skip}</option>
        {t.scale.map((s, i) => (
          <option key={i} value={i + 1}>
            {i + 1} · {s}
          </option>
        ))}
      </select>
    </label>
  );
}
