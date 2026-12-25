"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Copy,
  Layers,
  LockKeyhole,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { Profile, Library, ProgramPlan } from "@enix/api-client";
import { builderText, libraryText, scheduleText } from "@enix/i18n";
import { Button, Notice, Panel, Segment, Sheet } from "@enix/ui";
import { timeZones } from "../account/calendar";
import { BuilderDay } from "./BuilderDay";
import { needsPro } from "./tier";
import {
  focusInvalid,
  IconButton,
  Input,
  Order,
  type Feedback,
  type Text,
} from "./BuilderFields";
import {
  compilePlan,
  draftOf,
  firstDate,
  lastDate,
  limits,
  move,
  newDay,
  setMode,
  sharingBlocks,
  type Draft,
  type DraftBlock,
  type DraftDay,
  type SharingBlock,
} from "./builderModel";
import "./builder.css";

type Props = {
  profile: Profile;
  library: Library;
  initial: ProgramPlan;
  editing: boolean;
  resetsCoachEdits: boolean;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (plan: ProgramPlan) => void;
};

function SharingNotice({
  library,
  draft,
  blocks,
  locale,
  edit,
}: {
  library: Library;
  draft: Draft;
  blocks: SharingBlock[];
  locale: Profile["locale"];
  edit: (target: SharingBlock) => void;
}) {
  if (!blocks.length) return null;
  const t = builderText[locale];
  function position(target: SharingBlock) {
    const block = draft.blocks[target.blockIndex]!;
    const day = block.days[target.dayIndex]!;
    const item = day.items[target.index]!;
    const id = target.role === "primary" ? item.exerciseId : item.alternativeId;
    const exercise = library.exercises.find((row) => row.id === id);
    return (
      <button
        key={target.itemId + target.role}
        type="button"
        data-builder-blocked={target.role}
        onClick={() => edit(target)}
      >
        <span>
          <small>
            {t.block} {target.blockIndex + 1} ·{" "}
            {day.name.trim() || t.day + " " + (target.dayIndex + 1)} ·{" "}
            {target.index + 1}. {t.position[target.role]}
          </small>
          <b>{exercise?.[locale].name ?? t.missing}</b>
        </span>
        <ChevronRight size={18} aria-hidden />
      </button>
    );
  }
  return (
    <Panel className="pb-sharing" data-builder-sharing>
      <h2 className="pb-heading">
        <LockKeyhole size={18} aria-hidden /> {t.limited} · {blocks.length}
      </h2>
      <p>
        {blocks.some((b) => b.reason === "missing")
          ? t.unavailablePlan
          : t.privatePlan}
      </p>
      <div className="pb-sharing-list">{blocks.slice(0, 2).map(position)}</div>
      {blocks.length > 2 && (
        <details>
          <summary>
            {t.remaining} · {blocks.length - 2}
          </summary>
          <div className="pb-sharing-list">{blocks.slice(2).map(position)}</div>
        </details>
      )}
    </Panel>
  );
}

function Weeks({
  block,
  pro,
  fixed,
  t,
  feedback,
  change,
}: {
  block: DraftBlock;
  pro: boolean;
  fixed: boolean;
  t: Text;
  feedback: Feedback;
  change: (patch: Partial<DraftBlock>) => void;
}) {
  const { weeks } = block;
  const label = fixed ? t.week : t.cycle;
  function patch(index: number, values: Partial<DraftBlock["weeks"][number]>) {
    change({
      weeks: weeks.map((row, i) => (i === index ? { ...row, ...values } : row)),
    });
  }
  return (
    <Panel className="pb-stack">
      <h2 className="pb-heading">
        <CalendarDays size={21} />
        {fixed ? t.weeks : t.cycles}
      </h2>
      <p className="pb-hint">{t.loadingHint}</p>
      {!pro && (
        <p className="pb-hint">
          {t.periodization}{" "}
          <a
            href="#subscription"
            data-tier-periodization
            className="pb-tier-link"
          >
            {t.plans}
          </a>
        </p>
      )}
      <div className="pb-weeks">
        {weeks.map((week, n) => (
          <div key={n} className="pb-week" data-builder-week={n}>
            <div>
              <strong>
                {label} {n + 1}
              </strong>
              <label className="pb-check">
                <input
                  type="checkbox"
                  data-builder-deload
                  disabled={!pro && !week.deload}
                  checked={week.deload}
                  onChange={(event) =>
                    patch(n, { deload: event.target.checked })
                  }
                />
                {t.deload}
              </label>
            </div>
            <Input
              data-builder-delta
              disabled={!pro && week.weightDeltaPct === "0"}
              label={t.delta}
              value={week.weightDeltaPct}
              autoComplete="off"
              error={feedback(block.id + ".week." + n)}
              onChange={(event) =>
                patch(n, { weightDeltaPct: event.target.value })
              }
            />
            {weeks.length > 1 && (
              <IconButton
                data-builder-remove-week={n}
                label={t.remove + " · " + label + " " + (n + 1)}
                onClick={() =>
                  change({ weeks: weeks.filter((_, i) => i !== n) })
                }
              >
                <X size={18} />
              </IconButton>
            )}
          </div>
        ))}
      </div>
      {weeks.length < limits.weeks && (
        <Button
          data-builder-add-week
          variant="outline"
          onClick={() =>
            change({
              weeks: [...weeks, { weightDeltaPct: "0", deload: false }],
            })
          }
        >
          <Plus size={18} />
          {fixed ? t.addWeek : t.addCycle}
        </Button>
      )}
    </Panel>
  );
}

export function Builder({
  profile,
  library,
  initial,
  editing,
  resetsCoachEdits,
  busy,
  error,
  onCancel,
  onSave,
}: Props) {
  const { locale, theme } = profile;
  const t = builderText[locale];
  const muscles: Record<string, string> = libraryText[locale].muscles;
  const [draft, setDraft] = useState(() => draftOf(initial, locale));
  const pro = profile.entitlements?.pro === true;
  const simplify = !pro && needsPro(draft);
  const [selected, select] = useState(draft.blocks[0]!.id);
  const [opened, open] = useState<string | null>(null);
  const [target, setTarget] = useState<SharingBlock | null>(null);
  const returnDay = useRef<number | null>(null);
  const [checked, check] = useState(false);
  const [resetAccepted, acceptReset] = useState(false);
  const needsConsent = resetsCoachEdits && !resetAccepted;
  const [confirm, ask] = useState<"block" | DraftDay | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const focus = useRef<"block" | "error" | null>(null);
  useLayoutEffect(() => {
    if (returnDay.current != null) {
      form.current
        ?.querySelector<HTMLButtonElement>(
          '[data-builder-day="' + returnDay.current + '"]',
        )
        ?.focus();
      returnDay.current = null;
    }
    if (focus.current === "block")
      form.current
        ?.querySelector<HTMLInputElement>("[data-builder-block-name]")
        ?.select();
    if (focus.current === "error") focusInvalid(form.current);
    focus.current = null;
  });
  const zones = useMemo(() => timeZones(initial.timeZone), [initial.timeZone]);
  const { blocks } = draft;
  const fixed = draft.mode === "fixed";
  const blockIndex = blocks.findIndex((block) => block.id === selected);
  const block = blocks[blockIndex]!;
  const { days, priorities } = block;
  const current = days.find((day) => day.id === opened);
  const result = useMemo(
    () => compilePlan(draft, library.exercises, Object.keys(muscles)),
    [draft, library.exercises, muscles],
  );
  const blocked = useMemo(
    () => sharingBlocks(draft, library.exercises),
    [draft, library.exercises],
  );
  const feedback: Feedback = (key) => {
    const issue = checked && result.issues.find((row) => row.key === key);
    return issue ? t.issues[issue.code] : undefined;
  };
  function change(patch: Partial<DraftBlock>) {
    setDraft({
      ...draft,
      blocks: blocks.map((row) =>
        row.id === selected ? { ...block, ...patch } : row,
      ),
    });
  }
  function editDay(next: DraftDay) {
    change({ days: days.map((day) => (day.id === next.id ? next : day)) });
  }
  function addBlock() {
    if (!pro) return;
    const id = crypto.randomUUID();
    const next = {
      id,
      name: t.block + " " + (blocks.length + 1),
      priorities: [],
      weeks: [{ weightDeltaPct: "0", deload: false }],
      days: [newDay(draft, [], t.day + " 1")],
    };
    setDraft({ ...draft, blocks: [...blocks, next] });
    select(id);
    focus.current = "block";
  }
  function append(source?: DraftDay) {
    const suffix = " · " + t.copySuffix;
    const title = source?.name.trim();
    const label = title
      ? title.slice(0, 64 - suffix.length).replace(/[\uD800-\uDBFF]$/, "") +
        suffix
      : t.day + " " + (days.length + 1);
    const day = newDay(draft, days, label, source);
    change({ days: [...days, day] });
    if (!source) open(day.id);
  }
  function remove() {
    if (confirm === "block" && blocks.length > 1) {
      const remaining = blocks.filter((row) => row.id !== selected);
      setDraft({ ...draft, blocks: remaining });
      select(remaining[Math.min(blockIndex, remaining.length - 1)]!.id);
    } else if (confirm && confirm !== "block" && days.length > 1) {
      change({ days: days.filter((day) => day.id !== confirm.id) });
    }
    ask(null);
  }
  function save() {
    if (busy || needsConsent || simplify) return;
    if (result.value) return onSave(result.value);
    check(true);
    const first = result.issues[0];
    if (first?.blockId) select(first.blockId);
    if (first?.dayId) open(first.dayId);
    else if (checked && (!first?.blockId || first.blockId === selected))
      focusInvalid(form.current);
    else focus.current = "error";
  }

  return (
    <>
      <form
        className="pb pb-stack pb-builder"
        data-builder
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        noValidate
      >
        <Button
          variant="quiet"
          className="pb-back"
          data-builder-cancel
          onClick={onCancel}
        >
          <ArrowLeft size={18} />
          {t.back}
        </Button>
        <div className="pb-row pb-head">
          <h1 tabIndex={-1}>{editing ? t.edit : t.create}</h1>
          <Button
            type="submit"
            data-builder-save
            disabled={busy || needsConsent || simplify}
          >
            <Check size={18} />
            {editing ? t.update : t.save}
          </Button>
        </div>
        {simplify && (
          <p className="pb-tier-hint" data-tier-simplify role="status">
            {t.simplify}
          </p>
        )}
        {resetsCoachEdits && (
          <label className="pb-check">
            <input
              data-confirm-coach-reset
              type="checkbox"
              checked={resetAccepted}
              onChange={(event) => acceptReset(event.target.checked)}
            />
            {scheduleText[locale].confirmReset}
          </label>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        {checked && result.issues.length > 0 && (
          <Notice kind="error">{t.invalid}</Notice>
        )}
        <SharingNotice
          library={library}
          draft={draft}
          blocks={blocked}
          locale={locale}
          edit={(row) => {
            select(row.blockId);
            setTarget(row);
            open(row.dayId);
          }}
        />
        <Panel className="pb-settings">
          <Input
            data-builder-name
            label={t.programName}
            placeholder={t.nameHint}
            maxLength={64}
            value={draft.name}
            error={feedback("program.name")}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
          <div data-builder-mode>
            <Segment
              label={t.mode}
              value={draft.mode}
              options={[
                ["floating", t.floating],
                ["fixed", t.fixed],
              ]}
              choose={(mode) => setDraft(setMode(draft, mode))}
            />
          </div>
          <Input
            data-builder-date
            type="date"
            min={firstDate}
            max={lastDate}
            label={t.date}
            value={draft.startOn}
            error={feedback("program.date")}
            onChange={(event) =>
              setDraft({ ...draft, startOn: event.target.value })
            }
          />
          <label className="field">
            {t.zone}
            <select
              data-builder-zone
              value={draft.timeZone}
              onChange={(event) =>
                setDraft({ ...draft, timeZone: event.target.value })
              }
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t.unit}
            <select
              data-builder-unit
              value={draft.unit}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  unit: event.target.value === "kg" ? "kg" : "lb",
                })
              }
            >
              <option value="kg">{t.kg}</option>
              <option value="lb">{t.lb}</option>
            </select>
          </label>
          <p className="pb-hint">
            {fixed ? t.fixedInfo : t.floatingInfo}{" "}
            {draft.unit !== initial.unit && t.unitsHint}
          </p>
        </Panel>
        <div className="pb-flex pb-tabs" role="group" aria-label={t.blocks}>
          {blocks.map((row, n) => {
            const invalid =
              checked &&
              result.issues.some((issue) => issue.blockId === row.id);
            return (
              <button
                type="button"
                className="pb-tab"
                key={row.id}
                data-builder-block={n}
                aria-pressed={row.id === selected}
                onClick={() => select(row.id)}
              >
                <Layers size={17} />
                {t.block} {n + 1}
                {invalid && (
                  <span className="pb-error" aria-label={t.invalid}>
                    !
                  </span>
                )}
              </button>
            );
          })}
          {blocks.length < limits.blocks && (
            <Button
              variant="quiet"
              data-builder-add-block
              disabled={!pro}
              onClick={addBlock}
            >
              <Plus size={18} />
              {t.addBlock}
              {!pro && " · Pro"}
            </Button>
          )}
        </div>
        <div className="pb-workspace">
          <Panel className="pb-stack pb-block">
            <div className="pb-row pb-block-head">
              <Input
                data-builder-block-name
                label={t.blockName}
                maxLength={64}
                value={block.name}
                error={feedback(block.id + ".name")}
                onChange={(event) => change({ name: event.target.value })}
              />
              {blocks.length > 1 && (
                <div className="pb-tools">
                  <Order
                    at={blockIndex}
                    length={blocks.length}
                    label={t.block + " " + (blockIndex + 1)}
                    t={t}
                    shift={(step) =>
                      setDraft({
                        ...draft,
                        blocks: move(blocks, blockIndex, step),
                      })
                    }
                  />
                  <IconButton
                    data-builder-remove-block
                    label={t.removeBlock}
                    onClick={() => ask("block")}
                  >
                    <Trash2 size={18} />
                  </IconButton>
                </div>
              )}
            </div>
            <label className="field">
              {t.priority}
              <select
                data-builder-priority
                value=""
                disabled={priorities.length >= limits.priorities}
                onChange={(event) =>
                  change({ priorities: [...priorities, event.target.value] })
                }
              >
                <option value="" disabled>
                  {t.addPriority}
                </option>
                {Object.entries(muscles).map(([key, label]) => (
                  <option
                    key={key}
                    value={key}
                    disabled={priorities.includes(key)}
                  >
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {!!priorities.length && (
              <div className="pb-flex">
                {priorities.map((key) => (
                  <button
                    key={key}
                    className="pb-chip"
                    type="button"
                    onClick={() =>
                      change({
                        priorities: priorities.filter((value) => value !== key),
                      })
                    }
                    aria-label={t.remove + " · " + muscles[key]}
                  >
                    {muscles[key]}
                    <X size={15} />
                  </button>
                ))}
              </div>
            )}
            <h2 className="pb-heading">
              {t.days}{" "}
              <small>
                {days.length} / {limits.days}
              </small>
            </h2>
            <div className="pb-days">
              {days.map((day, index) => {
                const issue =
                  checked && result.issues.find((row) => row.dayId === day.id);
                const name = day.name.trim() || t.day + " " + (index + 1);
                return (
                  <div key={day.id} className="pb-day">
                    <button
                      type="button"
                      data-builder-day={index}
                      className="pb-open"
                      onClick={() => open(day.id)}
                    >
                      <span className="pb-number">{index + 1}</span>
                      <span>
                        <b>{name}</b>
                        {fixed && day.weekday && (
                          <small>{t.weekdays[day.weekday - 1]}</small>
                        )}
                        <small>
                          {day.items.length
                            ? t.exerciseCount +
                              " " +
                              day.items.length +
                              " · " +
                              t.setCount +
                              " " +
                              day.items.reduce(
                                (sum, item) => sum + item.sets.length,
                                0,
                              )
                            : t.editDay}
                        </small>
                        {issue && (
                          <span className="pb-error">
                            {t.issues[issue.code]}
                          </span>
                        )}
                      </span>
                      <ChevronRight size={19} />
                    </button>
                    <div className="pb-tools">
                      {!fixed && (
                        <Order
                          at={index}
                          length={days.length}
                          label={name}
                          t={t}
                          shift={(step) =>
                            change({ days: move(days, index, step) })
                          }
                        />
                      )}
                      {days.length < limits.days && (
                        <IconButton
                          label={t.copy + " · " + name}
                          data-builder-copy-day={index}
                          onClick={() => append(day)}
                        >
                          <Copy size={17} />
                        </IconButton>
                      )}
                      {days.length > 1 && (
                        <IconButton
                          label={t.removeDay + " · " + name}
                          data-builder-remove-day={index}
                          onClick={() => ask(day)}
                        >
                          <Trash2 size={17} />
                        </IconButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {days.length < limits.days && (
              <Button
                variant="outline"
                data-builder-add-day
                onClick={() => append()}
              >
                <Plus size={18} />
                {t.addDay}
              </Button>
            )}
          </Panel>
          <Weeks {...{ block, pro, fixed, t, feedback, change }} />
        </div>
      </form>
      {current && (
        <BuilderDay
          target={target}
          day={current}
          days={days}
          fixed={fixed}
          profile={profile}
          library={library}
          unit={draft.unit}
          issues={result.issues.filter((row) => row.dayId === current.id)}
          showErrors={checked}
          update={editDay}
          onClose={() => {
            if (
              target &&
              !blocked.some(
                (row) =>
                  row.itemId === target.itemId && row.role === target.role,
              )
            )
              returnDay.current = target.dayIndex;
            setTarget(null);
            open(null);
          }}
        />
      )}
      {confirm && (
        <Sheet
          title={confirm === "block" ? t.removeBlock : t.removeDay}
          locale={locale}
          theme={theme}
          label={t.close}
          onClose={() => ask(null)}
        >
          <div className="pb pb-stack">
            <h3>{confirm === "block" ? block.name : confirm.name}</h3>
            <p>{confirm === "block" ? t.removeBlockInfo : t.removeDayInfo}</p>
            <div className="pb-flex">
              <Button variant="outline" onClick={() => ask(null)}>
                {t.cancel}
              </Button>
              <Button data-builder-confirm onClick={remove}>
                <Trash2 size={17} />
                {t.remove}
              </Button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}
