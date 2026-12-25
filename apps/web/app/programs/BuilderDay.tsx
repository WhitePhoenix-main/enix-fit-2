import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Copy,
  Dumbbell,
  LockKeyhole,
  Plus,
  TrendingUp,
  Trash2,
  X,
} from "lucide-react";
import type { Exercise, Library, Profile, ProgramPlan } from "@enix/api-client";
import { builderText, libraryText, scheduleText } from "@enix/i18n";
import { Button, Field, Notice, Sheet } from "@enix/ui";
import { basicStrategy } from "./tier";
import { empty, matches } from "../library/search";
import { Motion } from "../library/Motion";
import { hasDiagram } from "../library/media";
import {
  focusInvalid,
  IconButton,
  Input,
  Order,
  type Feedback,
  type Text,
} from "./BuilderFields";
import {
  copyWorkingWeight,
  freshGoal,
  freshItem,
  keepsWeight,
  limits,
  move,
  replaceExercise,
  replacements,
  strategies,
  supportsDouble,
  workingWeight,
  type DraftDay,
  type DraftGoal,
  type DraftItem,
  type Issue,
  type SharingBlock,
  type SharingRole,
} from "./builderModel";

type Props = {
  day: DraftDay;
  days: DraftDay[];
  fixed: boolean;
  unit: ProgramPlan["unit"];
  library: Library;
  profile: Profile;
  issues: Issue[];
  showErrors: boolean;
  target?: SharingBlock | null;
  update: (next: DraftDay) => void;
  onClose: () => void;
};

type Picking =
  { action: "add" } | { action: "alternative" | "replace"; item: DraftItem };

function Catalog({
  locale,
  library,
  picking,
  choose,
  back,
}: {
  locale: Profile["locale"];
  library: Library;
  picking: Picking;
  choose: (row: Exercise) => void;
  back: () => void;
}) {
  const [query, search] = useState("");
  const t = builderText[locale];
  const lib = libraryText[locale];
  const recommended =
    picking.action === "add"
      ? []
      : replacements(
          picking.item,
          picking.action === "replace" ? "primary" : "alternative",
          library.exercises,
        );
  const previous =
    picking.action === "replace" &&
    picking.item.sets.some((goal) => goal.weight.trim())
      ? library.exercises.find((row) => row.id === picking.item.exerciseId)
      : undefined;
  const priority = (row: Exercise) => {
    const index = recommended.indexOf(row);
    return index < 0 ? 0 : recommended.length - index;
  };
  const list = matches(library.exercises, library.gyms, {
    ...empty,
    query,
  })
    .filter(
      (row) => picking.action === "add" || row.id !== picking.item.exerciseId,
    )
    .sort((a, b) => priority(b) - priority(a));
  return (
    <div className="pb pb-stack">
      <Button variant="quiet" className="pb-back" onClick={back}>
        <ArrowLeft size={18} />
        {t.backDay}
      </Button>
      {picking.action === "replace" && (
        <p className="pb-hint">{t.replaceHint}</p>
      )}
      <Field
        data-builder-search
        type="search"
        label={lib.search}
        placeholder={lib.find}
        value={query}
        maxLength={100}
        onChange={(event) => search(event.target.value)}
      />
      <p role="status" className="pb-hint">
        {list.length ? lib.matches + " · " + list.length : lib.noMatches}
      </p>
      <div className="pb-catalog">
        {list.map((row) => (
          <button
            type="button"
            key={row.id}
            data-builder-pick={row.id}
            onClick={() => choose(row)}
          >
            <span aria-hidden="true" className="pb-thumb">
              {hasDiagram(row) ? (
                <Motion compact media={row.media} locale={locale} />
              ) : (
                <Dumbbell size={21} />
              )}
            </span>
            <span>
              <b>{row[locale].name}</b>
              <small>{lib.loads[row.load as keyof typeof lib.loads]}</small>
              {row.custom && <small data-builder-personal>{t.personal}</small>}
              {recommended.includes(row) && (
                <small className="pb-compatible">{t.compatible}</small>
              )}
              {previous && !keepsWeight(previous, row) && (
                <small>{t.weightWillClear}</small>
              )}
            </span>
            <Plus size={19} />
          </button>
        ))}
      </div>
    </div>
  );
}

function TransferWarnings({
  item,
  library,
  locale,
  choose,
}: {
  item: DraftItem;
  library: Library;
  locale: Profile["locale"];
  choose: (role: SharingRole, row: Exercise) => void;
}) {
  const t = builderText[locale];
  const loads = libraryText[locale].loads;
  const positions = (["primary", "alternative"] as const).flatMap((role) => {
    const id = role === "primary" ? item.exerciseId : item.alternativeId;
    if (id === null) return [];
    const exercise = library.exercises.find((row) => row.id === id);
    if (exercise?.custom === false) return [];
    return [{ role, exercise }];
  });
  if (!positions.length) return null;
  return (
    <div className="pb-private">
      <strong>
        <LockKeyhole size={16} aria-hidden />
        {t.limited}
      </strong>
      {positions.some(({ exercise }) => exercise) && <p>{t.privateHint}</p>}
      {positions.map(({ role, exercise }) => {
        const suggestions = replacements(item, role, library.exercises);
        const hasWeight =
          role === "primary" && item.sets.some((goal) => goal.weight.trim());
        return (
          <div
            key={role}
            id={item.id + "-" + role}
            role="group"
            aria-label={t.limited + " · " + t.position[role]}
            tabIndex={-1}
            data-builder-private={role}
            className="pb-replacement"
          >
            <b>
              {t.position[role]} · {exercise?.[locale].name ?? t.missing}
            </b>
            {!exercise && <p>{t.unavailableHint}</p>}
            <p className="pb-hint">
              {suggestions.length ? t.editorials : t.chooseManually}
            </p>
            <div className="pb-sharing-list">
              {suggestions.map((row) => (
                <button
                  type="button"
                  key={row.id}
                  data-builder-suggest={row.id}
                  onClick={() => choose(role, row)}
                >
                  <span>
                    <b>{row[locale].name}</b>
                    <small>
                      {loads[row.load as keyof typeof loads]}
                      {hasWeight &&
                        !keepsWeight(exercise, row) &&
                        " · " + t.weightWillClear}
                    </small>
                  </span>
                  <ArrowLeftRight size={17} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Goal({
  goal,
  index,
  load,
  unit,
  t,
  feedback,
  update,
  remove,
  copyWeight,
}: {
  goal: DraftGoal;
  index: number;
  load?: string;
  unit: string;
  t: Text;
  feedback: Feedback;
  update: (goal: DraftGoal) => void;
  remove?: () => void;
  copyWeight?: { enabled: boolean; done: boolean; apply: () => void };
}) {
  const weighted = load !== "bodyweight";
  const weightLabel =
    load === "perDumbbell"
      ? t.singleWeight
      : load === "total"
        ? t.totalWeight
        : t.weight;
  function measure(
    key: "weight" | "rir" | "rpe" | "repsMin" | "repsMax",
    label: string,
  ) {
    const whole = key === "repsMin" || key === "repsMax";
    return (
      <Input
        label={label}
        data-goal={key}
        value={goal[key]}
        inputMode={whole ? "numeric" : "decimal"}
        placeholder={whole ? undefined : "—"}
        autoComplete="off"
        error={feedback(goal.id + "." + key)}
        onChange={(event) => update({ ...goal, [key]: event.target.value })}
      />
    );
  }
  return (
    <fieldset className="pb-goal" data-builder-goal={index}>
      <legend>
        {t.goal} {index + 1}
      </legend>
      {remove && (
        <IconButton
          data-builder-remove-set
          label={t.remove + " · " + t.goal + " " + (index + 1)}
          onClick={remove}
        >
          <X size={17} />
        </IconButton>
      )}
      <div className={"pb-goal-grid" + (weighted ? "" : " pb-no-weight")}>
        <label className="field">
          {t.kind}
          <select
            data-goal="kind"
            value={goal.kind}
            onChange={(event) =>
              update({
                ...goal,
                kind: event.target.value === "work" ? "work" : "warmup",
              })
            }
          >
            <option value="work">{t.work}</option>
            <option value="warmup">{t.warmup}</option>
          </select>
        </label>
        {weighted && measure("weight", weightLabel + ", " + unit)}
        {measure("repsMin", t.repsMin)}
        {measure("repsMax", t.repsMax)}
        {measure("rir", "RIR")}
        {measure("rpe", "RPE")}
      </div>
      {copyWeight && (
        <div className="pb-copy-weight">
          <Button
            variant="quiet"
            data-builder-copy-weight
            disabled={!copyWeight.enabled}
            onClick={copyWeight.apply}
          >
            <Copy size={16} aria-hidden />
            {t.copyWork}
          </Button>
          {copyWeight.done && <small role="status">{t.copiedWork}</small>}
        </div>
      )}
    </fieldset>
  );
}

function Item({
  item,
  index,
  day,
  profile,
  library,
  unit,
  feedback,
  update,
  pick,
  choose,
  cleared,
}: Pick<Props, "day" | "profile" | "library" | "unit" | "update"> & {
  item: DraftItem;
  index: number;
  feedback: Feedback;
  pick: (picking: Picking) => void;
  choose: (role: SharingRole, row: Exercise) => void;
  cleared: boolean;
}) {
  const { locale } = profile;
  const t = builderText[locale];
  const lib = libraryText[locale];
  const exercise = library.exercises.find((row) => row.id === item.exerciseId);
  const alternate = library.exercises.find(
    (row) => row.id === item.alternativeId,
  );
  const name = exercise?.[locale].name ?? t.missing;
  const strategyLabels = scheduleText[locale].strategy;
  const pro = profile.entitlements?.pro === true;
  const strategy = useRef<HTMLSelectElement>(null);
  const adding = useRef(false);
  const [copied, mark] = useState<DraftGoal[] | null>(null);
  const work = item.sets.filter((row) => row.kind === "work");
  const copy =
    exercise && exercise.load !== "bodyweight" && work.length > 1
      ? {
          enabled: workingWeight(item) !== null,
          done: copied === item.sets,
          apply() {
            const { sets } = copyWorkingWeight(item);
            change({ sets });
            mark(sets);
          },
        }
      : undefined;
  useLayoutEffect(() => {
    if (!adding.current) return;
    adding.current = false;
    const root = document.getElementById(item.id);
    if (
      document.activeElement === document.body ||
      document.activeElement === root?.querySelector("[data-builder-add-set]")
    )
      root
        ?.querySelector<HTMLElement>(
          '[data-builder-goal="' + (item.sets.length - 1) + '"] select',
        )
        ?.focus();
  }, [item.id, item.sets.length]);
  function change(patch: Partial<DraftItem>) {
    update({
      ...day,
      items: day.items.map((row) =>
        row.id === item.id ? { ...row, ...patch } : row,
      ),
    });
  }
  function append() {
    adding.current = true;
    const goal = freshGoal(item.sets.at(-1));
    change({ sets: [...item.sets, goal] });
  }
  const missing = feedback(item.id + ".exercise");
  const altError = feedback(item.id + ".alternative");
  return (
    <section
      data-builder-item={index}
      id={item.id}
      className="pb-item pb-stack"
      aria-labelledby={item.id + "-title"}
    >
      <div className="pb-row">
        <div className="pb-grow">
          <h3 id={item.id + "-title"} tabIndex={-1}>
            {index + 1}. {name}
          </h3>
          {exercise && (
            <small className="pb-hint" data-builder-load={exercise.load}>
              {lib.loads[exercise.load as keyof typeof lib.loads]}
            </small>
          )}
        </div>
        <div className="pb-tools">
          <Order
            at={index}
            length={day.items.length}
            label={name}
            t={t}
            shift={(step) =>
              update({ ...day, items: move(day.items, index, step) })
            }
          />
          <IconButton
            data-builder-remove-item
            label={t.remove + " · " + name}
            onClick={() =>
              update({
                ...day,
                items: day.items.filter((row) => row.id !== item.id),
              })
            }
          >
            <Trash2 size={18} />
          </IconButton>
        </div>
      </div>
      <div className="pb-flex">
        <Button
          variant="outline"
          data-builder-replace
          aria-invalid={!!missing}
          onClick={() => pick({ action: "replace", item })}
        >
          <ArrowLeftRight size={16} />
          {t.replace}
        </Button>
        <div className="pb-alt">
          <Button
            variant="outline"
            data-builder-alternative
            aria-invalid={!!altError}
            onClick={() => pick({ action: "alternative", item })}
          >
            {item.alternativeId
              ? t.alternate + " · " + (alternate?.[locale].name ?? t.missing)
              : t.addAlternate}
          </Button>
          {item.alternativeId && (
            <IconButton
              data-builder-remove-alternative
              label={t.removeAlternate}
              onClick={() => change({ alternativeId: null })}
            >
              <X size={18} />
            </IconButton>
          )}
        </div>
      </div>
      {(missing || altError) && (
        <span className="pb-error">{missing ?? altError}</span>
      )}
      {cleared && (
        <p data-builder-weight-reset className="pb-reset" role="status">
          {exercise?.load === "bodyweight" ? t.bodyweightReset : t.weightReset}
        </p>
      )}
      <TransferWarnings {...{ item, library, locale, choose }} />
      <div className="pb-item-fields">
        <label className="field">
          {t.strategy}
          <select
            ref={strategy}
            data-builder-strategy
            value={item.strategy}
            onChange={(event) => change({ strategy: event.target.value })}
          >
            {strategies.map((key) => (
              <option
                key={key}
                value={key}
                disabled={!pro && !basicStrategy(key)}
              >
                {strategyLabels[key]}
                {!pro && !basicStrategy(key) && " · Pro"}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t.group}
          <select
            data-builder-group
            value={item.group}
            onChange={(event) => change({ group: Number(event.target.value) })}
          >
            <option value="0">{t.separate}</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <Input
          data-builder-rest
          label={t.rest}
          inputMode="numeric"
          value={item.restSeconds}
          onChange={(event) => change({ restSeconds: event.target.value })}
          error={feedback(item.id + ".rest")}
        />
      </div>
      {exercise &&
        supportsDouble(exercise) &&
        work.length > 0 &&
        (item.strategy === "double" ? (
          <p className="pb-hint" data-builder-double-hint>
            {t.doubleHint}
          </p>
        ) : (
          <Button
            variant="quiet"
            className="pb-double"
            data-builder-double
            onClick={() => {
              change({ strategy: "double" });
              strategy.current?.focus();
            }}
          >
            <TrendingUp size={18} aria-hidden />
            {t.useDouble}
          </Button>
        ))}
      <div className="pb-goals">
        {item.sets.map((goal, at) => (
          <Goal
            key={goal.id}
            index={at}
            goal={goal}
            unit={t[unit]}
            t={t}
            load={exercise?.load}
            copyWeight={goal.id === work[0]?.id ? copy : undefined}
            feedback={feedback}
            update={(next) =>
              change({
                sets: item.sets.map((row) => (row.id === next.id ? next : row)),
              })
            }
            remove={
              item.sets.length > 1
                ? () =>
                    change({
                      sets: item.sets.filter((row) => row.id !== goal.id),
                    })
                : undefined
            }
          />
        ))}
      </div>
      {item.sets.length < limits.sets && (
        <Button variant="outline" data-builder-add-set onClick={append}>
          <Plus size={17} />
          {t.addSet}
        </Button>
      )}
    </section>
  );
}

export function BuilderDay({
  day,
  days,
  fixed,
  profile,
  library,
  unit,
  issues,
  showErrors,
  target,
  update,
  onClose,
}: Props) {
  const { locale, theme } = profile;
  const t = builderText[locale];
  const [picking, pick] = useState<Picking | null>(null);
  const [checked, check] = useState(showErrors);
  const [cleared, rememberCleared] = useState<DraftGoal[] | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const feedback: Feedback = (key) => {
    const issue = checked && issues.find((row) => row.key === key);
    return issue ? t.issues[issue.code] : undefined;
  };
  const title = !picking
    ? t.dayTitle
    : picking.action === "add"
      ? t.choose
      : picking.action === "replace"
        ? t.change
        : t.alternate;
  const returning = useRef<string | null>(null);
  // Sheet focuses its close button when its title changes. Respect any other
  // focus target the user has already chosen.
  useEffect(() => {
    if (target && !picking && !returning.current) {
      // On first open Radix mounts its portal after the parent effect.
      const frame = requestAnimationFrame(() => {
        if (
          document.activeElement !== document.body &&
          !document.activeElement?.matches(".sheet-head button")
        )
          return;
        const notice = document.getElementById(
          target.itemId + "-" + target.role,
        );
        notice?.focus({ preventScroll: true });
        notice?.scrollIntoView({ block: "center" });
      });
      return () => cancelAnimationFrame(frame);
    }
    if (
      document.activeElement !== document.body &&
      !document.activeElement?.matches(".sheet-head button")
    )
      return;
    if (picking) {
      document.querySelector<HTMLElement>("[data-builder-search]")?.focus();
    } else if (returning.current) {
      const id = returning.current;
      returning.current = null;
      const target =
        id === "add"
          ? editor.current?.querySelector<HTMLElement>(
              "[data-builder-add-item]",
            )
          : document.getElementById(id + "-title");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    } else if (showErrors) focusInvalid(editor.current);
  }, [picking, showErrors, target]);
  function back(itemId?: string) {
    returning.current = itemId ?? "add";
    pick(null);
  }
  function choose(row: Exercise) {
    if (!picking) return;
    if (picking.action === "add") {
      const item = freshItem(row.id);
      update({ ...day, items: [...day.items, item] });
      back(item.id);
      return;
    }
    substitute(
      picking.item,
      picking.action === "replace" ? "primary" : "alternative",
      row,
    );
    back(picking.item.id);
  }
  function substitute(item: DraftItem, role: SharingRole, row: Exercise) {
    const previous = library.exercises.find((e) => e.id === item.exerciseId);
    const next =
      role === "primary"
        ? replaceExercise(item, previous, row)
        : { ...item, alternativeId: row.id };
    if (role === "primary")
      rememberCleared(
        item.sets.some((goal) => goal.weight.trim()) &&
          !keepsWeight(previous, row)
          ? next.sets
          : null,
      );
    update({
      ...day,
      items: day.items.map((item) => (item.id === next.id ? next : item)),
    });
  }
  useLayoutEffect(() => {
    if (checked && !showErrors) focusInvalid(editor.current);
  }, [checked, showErrors]);
  function done() {
    if (!issues.length) return onClose();
    if (checked) focusInvalid(editor.current);
    else check(true);
  }
  function cancelPicker() {
    back(picking && picking.action !== "add" ? picking.item.id : undefined);
  }
  return (
    <Sheet
      title={title}
      locale={locale}
      theme={theme}
      wide
      label={picking ? t.backDay : t.close}
      onClose={picking ? cancelPicker : onClose}
    >
      {picking ? (
        <Catalog
          library={library}
          locale={locale}
          picking={picking}
          choose={choose}
          back={cancelPicker}
        />
      ) : (
        <div className="pb" ref={editor} data-builder-editor>
          <div
            className="pb-stack pb-day-scroll"
            aria-label={t.dayTitle}
            role="group"
          >
            <div className={"pb-day-fields" + (fixed ? " pb-fixed" : "")}>
              <Input
                data-builder-day-name
                label={t.dayName}
                maxLength={64}
                value={day.name}
                error={feedback(day.id + ".name")}
                onChange={(event) =>
                  update({ ...day, name: event.target.value })
                }
              />
              {fixed && (
                <label className="field">
                  {t.weekday}
                  <select
                    data-builder-weekday
                    value={day.weekday ?? ""}
                    aria-invalid={!!feedback(day.id + ".weekday")}
                    onChange={(event) =>
                      update({ ...day, weekday: Number(event.target.value) })
                    }
                  >
                    {t.weekdays.map((label, n) => (
                      <option
                        key={n}
                        value={n + 1}
                        disabled={days.some(
                          (row) => row.id !== day.id && row.weekday === n + 1,
                        )}
                      >
                        {label}
                      </option>
                    ))}
                  </select>
                  {feedback(day.id + ".weekday") && (
                    <span className="pb-error">
                      {feedback(day.id + ".weekday")}
                    </span>
                  )}
                </label>
              )}
            </div>
            {!day.items.length && <Notice kind="empty">{t.emptyDay}</Notice>}
            {!!day.items.length && !profile.entitlements?.pro && (
              <p className="pb-hint">
                {t.advancedStrategies}{" "}
                <a
                  href="#subscription"
                  data-tier-strategy
                  className="pb-tier-link"
                >
                  {t.plans}
                </a>
              </p>
            )}
            {day.items.map((item, index) => (
              <Item
                key={item.id}
                cleared={cleared === item.sets}
                choose={(role, row) => {
                  substitute(item, role, row);
                  document.getElementById(item.id + "-title")?.focus();
                }}
                {...{
                  item,
                  index,
                  day,
                  profile,
                  library,
                  unit,
                  feedback,
                  update,
                  pick,
                }}
              />
            ))}
            {day.items.length > 0 && (
              <div className="pb-stack pb-guide">
                <p>{t.goalHint}</p>
                <p>{t.strategyHint}</p>
                <p>{t.groupHint}</p>
              </div>
            )}
            {checked && issues.length > 0 && (
              <Notice kind="error">
                {feedback(day.id + ".items") ?? t.invalid}
              </Notice>
            )}
          </div>
          <div className="pb-flex pb-day-actions">
            {day.items.length < limits.items && (
              <Button
                variant="outline"
                data-builder-add-item
                aria-invalid={!!feedback(day.id + ".items")}
                onClick={() => pick({ action: "add" })}
              >
                <Plus size={18} />
                {t.addItem}
              </Button>
            )}
            <Button data-builder-day-done onClick={done}>
              {t.done}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
