import { useLayoutEffect, useRef } from "react";
import { Cloud, Smartphone } from "lucide-react";
import type {
  WorkoutEntry,
  WorkoutSession,
  WorkoutSet,
} from "@enix/api-client";
import {
  conflictActionText,
  libraryText,
  offlineText,
  workoutText,
  type Locale,
} from "@enix/i18n";
import { Button } from "@enix/ui";
import { canReplace, type Collision } from "./queue";
import "./conflictAction.css";

type Choice = "local" | "server" | "free";
type View = "compare" | Choice;
type Props = {
  issue: Collision;
  locale: Locale;
  allowFree: boolean;
  view: View;
  change: (view: View | null) => void;
  choose: (issue: Collision, choice: Choice) => void;
};

type Row = { entry: WorkoutEntry; set: WorkoutSet; index: number };
function indexSets(session: WorkoutSession) {
  const entries = new Set<string>();
  const rows = new Map<string, Row>();
  for (const entry of session.data.entries) {
    if (!entry.id || !entry.exerciseId || entries.has(entry.id)) return null;
    entries.add(entry.id);
    for (const [index, set] of entry.sets.entries()) {
      if (!set.id || rows.has(set.id)) return null;
      rows.set(set.id, { entry, set, index });
    }
  }
  return rows;
}

function validWeight(weight: number | null): weight is number {
  return (
    weight !== null &&
    Number.isFinite(weight) &&
    weight >= 0 &&
    weight <= 99999.999 &&
    Number(weight.toFixed(3)) === weight
  );
}

// Name a weight only for one identifiable change. Session order can differ,
// and the same exercise may occur more than once in either version.
function changedWeight({ local, remote }: Collision, locale: Locale) {
  if (
    !local ||
    !remote ||
    local.unit !== remote.unit ||
    (local.unit !== "kg" && local.unit !== "lb")
  )
    return null;
  const mine = indexSets(local),
    theirs = indexSets(remote);
  if (!mine || !theirs) return null;
  const t = workoutText[locale];
  const unit = t[local.unit];
  let match = null;
  for (const [id, row] of mine) {
    const other = theirs.get(id);
    if (!other) continue;
    const a = row.set,
      b = other.set;
    if (a.skipped || b.skipped) continue;
    if (local.status === "completed" && (!a.done || !b.done)) continue;
    // A changed segment is another weight even when both parent weights are null.
    const parts = Math.max(a.segments.length, b.segments.length);
    for (let i = 0; i < parts; i++) {
      if ((a.segments[i]?.weight ?? null) !== (b.segments[i]?.weight ?? null))
        return null;
    }
    if (a.weight === b.weight) continue;
    if (
      match ||
      row.entry.id !== other.entry.id ||
      row.entry.exerciseId !== other.entry.exerciseId ||
      a.done !== b.done ||
      a.kind !== b.kind ||
      a.side !== b.side ||
      a.role !== b.role ||
      a.structure !== "regular" ||
      b.structure !== "regular" ||
      a.segments.length ||
      b.segments.length ||
      !validWeight(a.weight) ||
      !validWeight(b.weight)
    )
      return null;
    const left = local.snapshots.filter((s) => s.entryId === row.entry.id);
    const right = remote.snapshots.filter((s) => s.entryId === other.entry.id);
    const source = left[0],
      target = right[0];
    if (
      !source ||
      !target ||
      left.length !== 1 ||
      right.length !== 1 ||
      source.exerciseId !== row.entry.exerciseId ||
      target.exerciseId !== other.entry.exerciseId ||
      source.version !== target.version ||
      source.load !== target.load ||
      !["total", "perDumbbell", "added", "assisted"].includes(source.load)
    )
      return null;
    const loads: Record<string, string> = libraryText[locale].loads;
    const context = [
      source[locale] === target[locale] ? source[locale] : null,
      row.index === other.index ? t.set + " " + (row.index + 1) : null,
      a.kind === "warmup" ? t.warmup : null,
      !a.done ? t.draft : null,
      source.load === "total" ? null : loads[source.load],
    ]
      .filter(Boolean)
      .join(" · ");
    match = {
      context,
      local: a.weight.toLocaleString(locale) + " " + unit,
      server: b.weight.toLocaleString(locale) + " " + unit,
    };
  }
  return match;
}

export function ConflictAction({
  issue,
  locale,
  allowFree,
  view,
  change,
  choose,
}: Props) {
  const t = offlineText[locale],
    text = conflictActionText[locale];
  const replace = canReplace(issue);
  const weight = replace ? changedWeight(issue, locale) : null;
  const label = (side: "local" | "server") =>
    [text.keep, weight?.[side] ?? text.version, text[side]].join(" ");
  const previous = useRef(view);
  const warning = useRef<HTMLParagraphElement>(null);
  const localButton = useRef<HTMLButtonElement>(null);
  const serverButton = useRef<HTMLButtonElement>(null);
  const freeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = view;
    if (from === view) return;
    if (view !== "compare") warning.current?.focus();
    else if (from === "local") localButton.current?.focus();
    else if (from === "server") serverButton.current?.focus();
    else freeButton.current?.focus();
  }, [view]);

  const context = weight?.context && (
    <p className="conflict-row" data-conflict-row>
      <bdi>{weight.context}</bdi>
    </p>
  );
  if (
    view === "compare" ||
    (view === "free" && !allowFree) ||
    (view === "local" && !replace)
  ) {
    return (
      <div className="conflict-actions" role="group" aria-label={t.compare}>
        {context}
        {allowFree && (
          <Button
            ref={freeButton}
            data-keep-free
            onClick={() => change("free")}
          >
            {t.chooseFree}
          </Button>
        )}
        {replace && (
          <Button
            ref={localButton}
            data-keep-local
            onClick={() => change("local")}
          >
            <Smartphone size={17} />
            {label("local")}
          </Button>
        )}
        <Button
          ref={serverButton}
          variant="outline"
          data-keep-remote
          onClick={() => change("server")}
        >
          {replace && <Cloud size={17} />}
          {allowFree
            ? t.dropWorkout
            : replace
              ? label("server")
              : t.chooseRemote}
        </Button>
        {replace && <p>{text.whole}</p>}
      </div>
    );
  }
  return (
    <div className="conflict-actions">
      {context}
      <p
        ref={warning}
        tabIndex={-1}
        data-free-warning={view === "free" || undefined}
      >
        {view === "free"
          ? t.freeWarning
          : view === "local"
            ? t.replaceRemote
            : (replace ? text.replaceFromServer + " " : "") + t.replaceLocal}
      </p>
      <Button
        data-confirm-version
        onClick={() => {
          choose(issue, view);
          change(null);
        }}
      >
        {replace && view !== "free" ? label(view) : t.apply}
      </Button>
      <Button variant="quiet" onClick={() => change("compare")}>
        {t.back}
      </Button>
    </div>
  );
}
