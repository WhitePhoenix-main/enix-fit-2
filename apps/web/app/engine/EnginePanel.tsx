"use client";

import { useState } from "react";
import { Check, History, RefreshCw, SlidersHorizontal } from "lucide-react";
import type {
  EngineBook,
  EngineCard,
  EngineCommand,
  Library,
  Profile,
  ProgramView,
} from "@enix/api-client";
import { engineText, scheduleText } from "@enix/i18n";
import { Button, Field, Notice, Panel } from "@enix/ui";
import { planSnapshot } from "../programs/schedule";
import { basicStrategy } from "../programs/tier";
import { decisionText, Evaluation, goalText, mass, when } from "./EngineResult";
import {
  canAccept,
  currentCard,
  engineCommand,
  parseRule,
  proRules,
  restrictedCard,
  restoreForm,
  ruleForm,
  sameInputs,
  strategies,
  weightChoices,
  type InputKey,
  type RuleForm,
} from "./engineModel";
import "./engine.css";

type Props = {
  profile: Profile;
  library: Library;
  program: ProgramView;
  book: EngineBook | undefined;
  busy: boolean;
  error: string | null;
  onCommand: (cmd: EngineCommand) => void;
  onRefresh: () => void;
};

type CardAction = Pick<Props, "profile" | "busy" | "onCommand"> & {
  book: EngineBook;
  card: EngineCard;
};

function Reject({ profile, card, book, busy, onCommand }: CardAction) {
  const t = engineText[profile.locale];
  return (
    <Button
      data-engine-reject
      variant="outline"
      disabled={busy}
      onClick={() =>
        onCommand(engineCommand(book, { action: "reject", cardId: card.id }))
      }
    >
      {card.decision === "accepted"
        ? t.revoke
        : card.result.status === "suggest"
          ? t.reject
          : t.close}
    </Button>
  );
}

function Actions({
  card,
  profile,
  book,
  busy,
  onCommand,
  weight,
  changed,
  choose,
  restricted,
}: CardAction & {
  weight: number | null;
  changed: boolean;
  restricted: boolean;
  choose: (value: number) => void;
}) {
  const { locale } = profile;
  const t = engineText[locale];
  if (card.decision !== "open" && card.decision !== "accepted") return null;
  const canApprove =
    !restricted && book.mode === "adaptive" && canAccept(card, weight);
  const choices = weightChoices(card);
  const accepted = card.decision === "accepted";
  return (
    <div className="engine-stack engine-actions">
      {canApprove && choices.length > 1 && (
        <label className="field">
          {t.choose}
          <select
            data-engine-weight
            value={weight ?? ""}
            disabled={busy || changed}
            onChange={(event) => choose(Number(event.target.value))}
          >
            {choices.map((n) => (
              <option key={n} value={n}>
                {mass(n, card.unit, locale)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!restricted && (canApprove || accepted) && (
        <p className="engine-meta">{t.scope}</p>
      )}
      <div className="engine-buttons">
        {canApprove && (
          <Button
            data-engine-accept
            disabled={busy || changed}
            onClick={() =>
              onCommand(
                engineCommand(book, {
                  action: "accept",
                  cardId: card.id,
                  weight: weight === card.result.proposedWeight ? null : weight,
                }),
              )
            }
          >
            <Check size={18} />
            {t.accept}
          </Button>
        )}
        <Reject {...{ book, card, profile, busy, onCommand }} />
      </div>
    </div>
  );
}

export function EnginePanel({
  profile,
  library,
  program,
  book,
  busy,
  error,
  onCommand,
  onRefresh,
}: Props) {
  const [settings, configure] = useState<{
    scope: string;
    form: RuleForm;
    checked: boolean;
  } | null>(null);
  const [override, setOverride] = useState<{
    cardId: string;
    weight: number;
  } | null>(null);
  const [expanded, expand] = useState<string | null>(null);
  const { locale } = profile;
  const t = engineText[locale];
  const schedule = scheduleText[locale];
  const pro = proRules(profile.entitlements?.pro === true, book);
  const { next, plan } = program;
  if (next?.status !== "pending") return null;
  const title = (
    <div className="engine-row engine-head">
      <h2 tabIndex={-1}>{t.title}</h2>
      <Button
        data-engine-refresh
        disabled={busy}
        variant="quiet"
        onClick={onRefresh}
      >
        <RefreshCw size={17} />
        {t.refresh}
      </Button>
    </div>
  );
  if (!book || book.userId !== profile.id || library.userId !== profile.id) {
    const loading = !book && !error;
    return (
      <Panel
        className="engine-panel engine-stack"
        data-engine-panel
        data-tier-denied={error === t.featureRequired ? "" : undefined}
      >
        {title}
        <Notice kind={loading ? "loading" : "error"}>
          {loading ? t.loading : (error ?? t.unavailable)}
        </Notice>
      </Panel>
    );
  }
  const { reference, day } = planSnapshot(program, next);
  const scope = [profile.id, program.id, program.version, next.id].join("/");
  const active = settings?.scope === scope ? settings : null;
  const item =
    day.items.find((row) => row.id === active?.form.itemId) ?? day.items[0];
  if (!item) return null;
  const form =
    active?.form.itemId === item.id
      ? active.form
      : ruleForm(item, plan.unit, locale);
  const selectedGym = library.gyms.find((gym) => gym.id === form.gymId);
  const checked = !!active?.checked;
  const change = (patch: Partial<RuleForm>) => {
    setOverride(null);
    configure({ scope, form: { ...form, ...patch }, checked });
  };
  const current = currentCard(book.cards, reference, item.id);
  const paused = !!current && restrictedCard(current, pro);
  const history = book.cards.filter(
    (card) =>
      card.reference.programId === program.id && card.id !== current?.id,
  );
  const weight =
    current && current.id === override?.cardId
      ? override.weight
      : (current?.result.proposedWeight ?? null);
  const work = item.sets.filter((row) => row.kind === "work");
  const parsed = parseRule(form);
  const restricted = !pro && !basicStrategy(form.strategy);
  const changed =
    !!current && !sameInputs(current, selectedGym?.id ?? null, parsed.options);
  const help = strategies.find((key) => key === form.strategy);
  const unit = plan.unit === "kg" && locale === "ru" ? "кг" : plan.unit;

  function numberField(key: InputKey, label: string) {
    const invalid = checked && parsed.bad.includes(key);
    const code = key === "threshold" ? form.metric : key;
    const id = "engine-invalid-" + key;
    return (
      <div>
        <Field
          {...{ ["data-engine-" + (key === "maxStep" ? "step" : key)]: "" }}
          name={key}
          label={label}
          autoComplete="off"
          value={form[key]}
          inputMode={
            code === "total" || code === "minReps" ? "numeric" : "decimal"
          }
          aria-invalid={invalid}
          aria-describedby={invalid ? id : undefined}
          onChange={(event) => change({ [key]: event.target.value })}
        />
        {invalid && (
          <span className="engine-error" id={id}>
            {t.invalid[code]}
          </span>
        )}
      </div>
    );
  }
  return (
    <Panel className="engine-panel engine-stack" data-engine-panel>
      {title}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="engine-setting">
        <fieldset className="segment" disabled={busy}>
          <legend>{t.mode}</legend>
          <div>
            {(["manual", "adaptive"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={book.mode === mode}
                data-engine-mode={mode}
                onClick={() => {
                  if (book.mode !== mode)
                    onCommand(engineCommand(book, { action: "mode", mode }));
                }}
              >
                {t[mode]}
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <p>{book.mode === "manual" ? t.manualInfo : t.adaptiveInfo}</p>
          {book.cards.some(
            (row) => row.decision === "open" || row.decision === "accepted",
          ) && <p className="engine-meta">{t.modeWarning}</p>}
        </div>
      </div>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || restricted) return;
          if (!parsed.options) {
            configure({ scope, form, checked: true });
            const field = event.currentTarget.elements.namedItem(
              parsed.bad[0] ?? "",
            );
            if (field instanceof HTMLElement) field.focus();
            return;
          }
          onCommand(
            engineCommand(book, {
              action: "evaluate",
              reference,
              itemId: item.id,
              gymId: selectedGym?.id ?? null,
              options: parsed.options,
            }),
          );
        }}
      >
        <fieldset disabled={busy} className="engine-stack engine-form">
          <legend>
            {schedule.next} · {day.name}
          </legend>
          <div className="engine-grid">
            <label className="field">
              {t.item}
              <select
                data-engine-item
                value={item.id}
                onChange={(event) => {
                  const nextItem = day.items.find(
                    (row) => row.id === event.target.value,
                  );
                  if (!nextItem) return;
                  configure({
                    scope,
                    form: ruleForm(
                      nextItem,
                      plan.unit,
                      locale,
                      selectedGym?.id,
                    ),
                    checked: false,
                  });
                  setOverride(null);
                }}
              >
                {day.items.map((row, i) => {
                  const name =
                    library.exercises.find((e) => e.id === row.exerciseId)?.[
                      locale
                    ].name ?? schedule.unknown;
                  const card = currentCard(book.cards, reference, row.id);
                  return (
                    <option key={row.id} value={row.id}>
                      {i + 1}. {name}
                      {card &&
                      (card.decision === "accepted" ||
                        restrictedCard(card, pro))
                        ? " · " +
                          decisionText(card, locale, restrictedCard(card, pro))
                        : ""}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="field">
              {t.gym}
              <select
                data-engine-gym
                value={selectedGym?.id ?? ""}
                onChange={(event) => change({ gymId: event.target.value })}
              >
                <option value="">{t.noGym}</option>
                {library.gyms.map((gym) => (
                  <option key={gym.id} value={gym.id}>
                    {gym.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {t.strategy}
              <select
                data-engine-strategy
                value={form.strategy}
                onChange={(event) => change({ strategy: event.target.value })}
              >
                {strategies.map((key) => (
                  <option
                    key={key}
                    value={key}
                    disabled={!pro && !basicStrategy(key)}
                  >
                    {schedule.strategy[key]}
                    {!pro && !basicStrategy(key) && " · Pro"}
                  </option>
                ))}
              </select>
            </label>
            {numberField("maxStep", t.maxStep + ", " + unit)}
            {!restricted &&
              form.strategy === "percentage" &&
              numberField("percent", t.percent)}
            {!restricted &&
              form.strategy === "total" &&
              numberField("total", t.total)}
            {!restricted && form.strategy === "custom" && (
              <>
                <label className="field">
                  {t.metric}
                  <select
                    data-engine-metric
                    value={form.metric}
                    onChange={(event) =>
                      change({
                        metric:
                          event.target.value === "minRir"
                            ? "minRir"
                            : "minReps",
                        threshold: "",
                      })
                    }
                  >
                    <option value="minReps">{t.minReps}</option>
                    <option value="minRir">{t.minRir}</option>
                  </select>
                </label>
                {numberField("threshold", t.threshold)}
              </>
            )}
          </div>
          {!pro && (
            <p className="engine-meta">
              {t.basicRules} {restricted && t.chooseBasic}{" "}
              <a
                href="#subscription"
                data-tier-engine
                className="engine-tier-link"
              >
                {t.proRules}
              </a>
            </p>
          )}
          {help && !restricted && (
            <p className="engine-meta">{t.strategyHelp[help]}</p>
          )}
          {!selectedGym && !library.gyms.length && (
            <p className="engine-meta">{t.gymHelp}</p>
          )}
          {work.length > 0 && (
            <div className="engine-plan">
              <span>{t.plan}</span>
              <b>
                {work.every(
                  (row) =>
                    goalText(row, plan.unit, locale) ===
                    goalText(work[0]!, plan.unit, locale),
                )
                  ? work.length + " × " + goalText(work[0]!, plan.unit, locale)
                  : work
                      .map((row) => goalText(row, plan.unit, locale))
                      .join(" / ")}
              </b>
            </div>
          )}
          {checked && parsed.options === null && (
            <Notice kind="error">{t.check}</Notice>
          )}
          {current?.decision === "accepted" && (
            <p className="engine-meta">{t.recalcWarning}</p>
          )}
          <div className="engine-buttons">
            <Button
              type="submit"
              data-engine-evaluate
              disabled={busy || restricted}
            >
              <SlidersHorizontal size={17} />
              {current ? t.recalculate : t.evaluate}
            </Button>
          </div>
        </fieldset>
      </form>
      {current ? (
        <div data-engine-current>
          {changed && !paused && (
            <div className="engine-previous" data-engine-previous>
              <strong>{t.previous}</strong>
              <p>
                {current.result.status === "suggest" &&
                current.decision === "open"
                  ? t.changed
                  : t.changedResult}
              </p>
              {(pro || basicStrategy(current.options.strategy)) &&
                (current.gymId === null ||
                  library.gyms.some((g) => g.id === current.gymId)) && (
                  <Button
                    variant="outline"
                    data-engine-restore
                    disabled={busy}
                    onClick={() => {
                      setOverride(null);
                      configure({
                        scope,
                        form: restoreForm(current, item, locale),
                        checked: false,
                      });
                    }}
                  >
                    {t.restore}
                  </Button>
                )}
            </div>
          )}
          <Evaluation
            card={current}
            profile={profile}
            library={library}
            restricted={paused}
          >
            <Actions
              card={current}
              restricted={paused}
              {...{ book, profile, busy, onCommand, weight, changed }}
              choose={(value) =>
                setOverride({ cardId: current.id, weight: value })
              }
            />
          </Evaluation>
        </div>
      ) : (
        <p className="engine-meta">{t.initial}</p>
      )}
      {history.length > 0 && (
        <div className="engine-stack engine-history" data-engine-history>
          <h3>
            <History size={17} />
            {t.history}
          </h3>
          {history.map((card) => (
            <details
              key={card.id}
              open={expanded === card.id}
              onToggle={(event) => {
                if (event.currentTarget.open) expand(card.id);
                else expand((value) => (value === card.id ? null : value));
              }}
            >
              <summary>
                {locale === "ru" ? card.nameRu : card.nameEn} ·{" "}
                {decisionText(card, locale, restrictedCard(card, pro))}
                <span className="engine-meta">
                  {when(card.createdAt, profile)}
                </span>
              </summary>
              {expanded === card.id && (
                <Evaluation
                  {...{ card, library, profile }}
                  restricted={restrictedCard(card, pro)}
                >
                  {restrictedCard(card, pro) && (
                    <Reject {...{ book, card, profile, busy, onCommand }} />
                  )}
                </Evaluation>
              )}
            </details>
          ))}
        </div>
      )}
    </Panel>
  );
}
