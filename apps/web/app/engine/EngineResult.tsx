import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type {
  EngineCard,
  EngineSource,
  Library,
  PlanGoal,
  Profile,
} from "@enix/api-client";
import { engineText, libraryText, scheduleText } from "@enix/i18n";
import { Button } from "@enix/ui";
import {
  currentRule,
  sourceFacts,
  validTarget,
  verifiedCount,
} from "./engineModel";

type Language = Profile["locale"];
type Unit = EngineCard["unit"];

export function decisionText(
  card: EngineCard,
  locale: Language,
  restricted: boolean,
) {
  const t = engineText[locale];
  if (restricted) return t.paused;
  if (card.result.status !== "suggest") {
    if (card.decision === "open") return t.review;
    if (card.decision === "rejected") return t.closed;
  }
  return t.decision[card.decision];
}

function number(value: number, locale: Language) {
  return value.toLocaleString(locale, { maximumFractionDigits: 3 });
}
export function mass(value: number, unit: Unit, locale: Language) {
  return (
    number(value, locale) +
    " " +
    (unit === "kg" && locale === "ru" ? "кг" : unit)
  );
}
export function when(value: string, profile: Profile) {
  return new Date(value).toLocaleString(profile.locale, {
    timeZone: profile.timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
}
function effort(rir: number | null, rpe: number | null, locale: Language) {
  return [
    rir !== null && "RIR " + number(rir, locale),
    rpe !== null && "RPE " + number(rpe, locale),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function goalText(goal: PlanGoal, unit: Unit, locale: Language) {
  const reps =
    goal.repsMin === goal.repsMax
      ? String(goal.repsMin)
      : goal.repsMin + "–" + goal.repsMax;
  return [
    goal.weight === null
      ? reps + " " + engineText[locale].reps
      : mass(goal.weight, unit, locale) + " × " + reps,
    effort(goal.rir, goal.rpe, locale),
  ]
    .filter(Boolean)
    .join(" · ");
}

function Source({
  source,
  profile,
  showCount,
}: {
  source: EngineSource;
  profile: Profile;
  showCount: boolean;
}) {
  const { locale } = profile;
  const t = engineText[locale];
  const rows = sourceFacts(source);
  return (
    <section className="engine-source" data-engine-source={source.sessionId}>
      <div className="engine-row">
        <time dateTime={source.finishedAt}>
          {when(source.finishedAt, profile)}
        </time>
        <span className="engine-meta">
          {t.revision} {source.revision}
        </span>
      </div>
      {showCount && (
        <strong data-counted={source.counted === true}>
          {source.counted ? t.counted : t.uncounted}
        </strong>
      )}
      {rows.length ? (
        <ol>
          {rows.map((row, i) => (
            <li
              key={row.id}
              data-engine-source-set={row.id}
              data-done={row.done}
            >
              <span className="engine-meta">
                {t.set} {i + 1}
              </span>
              {row.done ? (
                <span>
                  {[
                    row.weight !== null &&
                      mass(row.weight, source.unit, locale),
                    row.reps !== null && row.reps + " " + t.reps,
                    effort(row.rir, row.rpe, locale),
                  ]
                    .filter(Boolean)
                    .join(" · ") || t.unknown}
                </span>
              ) : (
                <span className="engine-meta">{t.skipped}</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <span className="engine-meta">{t.unknown}</span>
      )}
    </section>
  );
}

type Props = {
  card: EngineCard;
  profile: Profile;
  library: Library;
  children?: ReactNode;
};

function Evidence({ card, profile, library }: Props) {
  const { locale } = profile;
  const t = engineText[locale];
  const { result, unit, options } = card;
  const counted =
    result.ruleVersion === currentRule &&
    result.comparableCount != null &&
    ((card.decision !== "open" && card.decision !== "accepted") ||
      (result.comparableCount === 0 &&
        !result.sources.some((row) => row.counted)) ||
      verifiedCount(card) != null);
  const gym = library.gyms.find((g) => g.id === card.gymId);
  const equipment: Record<string, string> = libraryText[locale].equipmentNames;
  const settings = [
    scheduleText[locale].strategy[options.strategy],
    options.percent !== null && "+" + number(options.percent, locale) + "%",
    options.total !== null && t.total + " ≥ " + options.total,
    options.threshold !== null &&
      options.metric &&
      t[options.metric] + " ≥ " + number(options.threshold, locale),
  ]
    .filter(Boolean)
    .join(" · ");
  const weights = result.availableWeights
    .map((value) => mass(value, unit, locale))
    .join(" · ");
  return (
    <div className="engine-stack engine-evidence">
      <h4>{t.details}</h4>
      <p className="engine-meta">
        {t.version} {card.reference.version} ·{" "}
        <time dateTime={card.createdAt}>{when(card.createdAt, profile)}</time>
      </p>
      <dl>
        <div>
          <dt>{t.rule}</dt>
          <dd data-engine-rule>{result.ruleVersion}</dd>
        </div>
        <div>
          <dt>{t.strategy}</dt>
          <dd>{settings}</dd>
        </div>
        <div>
          <dt>{t.maxStep}</dt>
          <dd>{mass(options.maxStep, unit, locale)}</dd>
        </div>
        <div>
          <dt>{t.exerciseVersion}</dt>
          <dd>{result.exerciseVersion}</dd>
        </div>
        <div>
          <dt>{t.equipment}</dt>
          <dd>
            {result.equipment.map((key) => equipment[key] ?? key).join(", ") ||
              "—"}
          </dd>
        </div>
        <div>
          <dt>{t.gym}</dt>
          <dd>{gym?.name ?? (card.gymId ? t.missingGym : t.noGym)}</dd>
        </div>
        <div>
          <dt>{t.weights}</dt>
          <dd data-engine-available>{weights || "—"}</dd>
        </div>
      </dl>
      <h4>{t.sources}</h4>
      {result.sources.length ? (
        <div className="engine-sources">
          {result.sources.map((row, i) => (
            <Source
              source={row}
              key={row.sessionId + row.entryId + i}
              profile={profile}
              showCount={counted}
            />
          ))}
        </div>
      ) : (
        <p className="engine-meta">{t.noSources}</p>
      )}
      {result.ruleVersion === "ENIX-PROG-01" && (
        <p className="engine-meta">{t.limit}</p>
      )}
      {result.ruleVersion === currentRule && (
        <p className="engine-meta">{t.positionLimit}</p>
      )}
    </div>
  );
}

export function Evaluation({
  card,
  profile,
  library,
  children,
  restricted,
  historical = false,
  changed = false,
  weight,
}: Props & {
  restricted: boolean;
  historical?: boolean;
  changed?: boolean;
  weight?: number | null;
}) {
  const [details, toggle] = useState(false);
  const detailsId = useId();
  const { locale } = profile;
  const t = engineText[locale];
  const { result, decision, unit, acceptedWeight } = card;
  const proposal =
    result.status === "suggest" && result.proposedWeight !== null;
  const selected =
    (decision === "accepted" || decision === "applied") &&
    acceptedWeight !== null;
  const goals = result.goals.filter((goal) => goal.kind === "work");
  const active = !restricted && !historical && !changed;
  const count = active ? verifiedCount(card) : null;
  const shownWeight = selected
    ? acceptedWeight
    : (weight ?? result.proposedWeight);
  const reps = result.proposedReps;
  const even = reps.every((value) => value === reps[0]);
  const target =
    active && shownWeight !== null && validTarget(card, shownWeight)
      ? mass(shownWeight, unit, locale) +
        " × " +
        (even ? reps[0] : reps.join(" / "))
      : null;
  const invalid = active && result.status === "suggest" && !target;
  const upper = goals[0]?.repsMax;
  const atMax =
    result.reason === "increase" &&
    count === 2 &&
    result.originalWeight != null &&
    upper != null &&
    goals.every((goal) => goal.repsMax === upper) &&
    result.sources.every((source) =>
      goals.every((_, i) => source.reps[i] === upper),
    );
  const load = result.load && libraryText[locale].loads[result.load];
  return (
    <article
      className="engine-stack engine-result"
      data-engine-card={card.id}
      data-engine-status={result.status}
      data-engine-reason={result.reason}
      data-engine-decision={decision}
      data-engine-restricted={restricted ? "" : undefined}
    >
      <div className="engine-summary">
        <div className="engine-row">
          <h3>
            {historical || restricted || changed || invalid
              ? t.previous
              : target
                ? t.oneWorkout
                : ["noGym", "equipment", "step"].includes(result.reason)
                  ? t.checkGym
                  : t.status[result.status]}
          </h3>
          <span className="engine-badge">
            {decisionText(card, locale, restricted)}
          </span>
        </div>
        {target && (
          <>
            <strong data-engine-target>{target}</strong>
            <p className="engine-meta">
              {even ? t.work + " · " + reps.length : t.bySet}
              {load && " · " + load}
            </p>
          </>
        )}
        {count && !target && !invalid && (
          <strong data-comparable={count} data-engine-progress>
            {count === 1 ? t.oneMatch : t.twoMatches}
          </strong>
        )}
        {!card.expiredReason && !restricted && (
          <p className="engine-reason">
            {invalid
              ? t.stale
              : atMax && result.originalWeight != null
                ? t.upperRange +
                  " (" +
                  mass(result.originalWeight, unit, locale) +
                  " × " +
                  upper +
                  ")."
                : result.reason === "needTwo" && count !== 1
                  ? t.moreEvidence
                  : t.reason[result.reason]}
          </p>
        )}
      </div>
      {restricted && (
        <p className="engine-plan">
          {decision === "accepted"
            ? t.pausedApproval
            : result.status === "suggest"
              ? t.pausedOffer
              : t.pausedReview}
        </p>
      )}
      {children}
      {!historical && (
        <Button
          variant="quiet"
          className="engine-toggle"
          data-engine-details
          aria-expanded={details}
          aria-controls={detailsId}
          onClick={() => toggle(!details)}
        >
          {t.details}
          <ChevronDown size={18} aria-hidden />
        </Button>
      )}
      <div
        className="engine-stack"
        id={detailsId}
        hidden={!historical && !details}
      >
        {goals.length > 0 && (
          <div>
            <h4>{t.work}</h4>
            <ol className="engine-targets">
              {goals.map((goal, i) => (
                <li key={goal.id} data-engine-goal={goal.id}>
                  <span className="engine-index">{i + 1}</span>
                  <div>
                    <small>{t.original}</small>
                    <b>{goalText(goal, unit, locale)}</b>
                    {result.originalReps[i] !== undefined && (
                      <small>
                        {t.draft} · {result.originalReps[i]}
                      </small>
                    )}
                  </div>
                  {proposal &&
                    result.proposedWeight !== null &&
                    result.proposedReps[i] !== undefined && (
                      <div>
                        <small>{t.proposal}</small>
                        <b>
                          {mass(result.proposedWeight, unit, locale)} ×{" "}
                          {result.proposedReps[i]}
                        </b>
                        {selected &&
                          (restricted ? (
                            <small data-engine-prior-weight>
                              {t.previouslySelected} ·{" "}
                              {mass(acceptedWeight, unit, locale)} ×{" "}
                              {result.proposedReps[i]}
                            </small>
                          ) : (
                            <strong data-engine-accepted>
                              {t.accepted} ·{" "}
                              {mass(acceptedWeight, unit, locale)} ×{" "}
                              {result.proposedReps[i]}
                            </strong>
                          ))}
                      </div>
                    )}
                </li>
              ))}
            </ol>
          </div>
        )}
        <Evidence {...{ card, profile, library }} />
      </div>
    </article>
  );
}
