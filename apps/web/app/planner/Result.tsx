import {
  ArrowRight,
  ArrowUpRight,
  ArrowUp,
  Check,
  CircleAlert,
  ListChecks,
  RotateCw,
} from "lucide-react";
import type {
  Exercise,
  Library,
  PlannerIssue,
  PlanItem,
  ProgramView,
  WorkoutSession,
} from "@enix/api-client";
import {
  builderText,
  libraryText,
  plannerText,
  scheduleText,
  type Locale,
} from "@enix/i18n";
import { Button, Panel } from "@enix/ui";
import {
  duration,
  goalRows,
  message,
  missingEquipment,
  type Review,
} from "./plannerModel";

type Props = {
  review: Review;
  library: Library;
  program: ProgramView | null;
  history: WorkoutSession[];
  selected: string[];
  stale: boolean;
  busy: boolean;
  ready: boolean;
  choose: (id: string) => void;
  recompute: () => void;
  onSource: (id: string) => void;
  edit: () => void;
  settings: () => void;
};

function Position({
  item,
  exercises,
  lang,
  unit,
}: {
  item: PlanItem;
  exercises: Map<string, Exercise>;
  lang: Locale;
  unit: "kg" | "lb";
}) {
  const s = scheduleText[lang],
    lib = libraryText[lang],
    e = exercises.get(item.exerciseId);
  const rows = goalRows(item.sets, lang, unit);
  return (
    <div className="pg-position">
      <strong>{e?.[lang].name ?? s.unknown}</strong>
      {e && (
        <p className="pg-meta">
          {message(lib.loads, e.load)} ·{" "}
          {e.equipment.map((k) => message(lib.equipmentNames, k)).join(" + ")}
        </p>
      )}
      {rows.map(({ title, count }, i) => (
        <p key={i}>
          {count} × {title}
        </p>
      ))}
      <p className="pg-meta">
        {s.rest} · {duration(item.restSeconds, lang)} ·{" "}
        {message(s.strategy, item.strategy)}
        {item.group > 0 && " · " + s.group + " " + item.group}
      </p>
      {item.alternativeId && (
        <p>
          {s.alternate} ·{" "}
          {exercises.get(item.alternativeId)?.[lang].name ?? s.unknown}
        </p>
      )}
    </div>
  );
}

function Evidence({
  ids,
  index,
  lang,
  onSource,
}: {
  ids: string[];
  index: Map<string, WorkoutSession>;
  lang: Locale;
  onSource: Props["onSource"];
}) {
  if (!ids.length) return null;
  const t = plannerText[lang];
  const rows = ids
    .map((k) => index.get(k))
    .filter((row): row is WorkoutSession => row?.status === "completed");
  return (
    <div className="pg-evidence">
      <small>
        {t.sessions} · {ids.length}
      </small>
      {rows.map((session) => (
        <button
          type="button"
          key={session.id}
          data-planner-source={session.id}
          onClick={() => onSource(session.id)}
        >
          <span>
            {new Intl.DateTimeFormat(lang, {
              dateStyle: "medium",
              timeZone: session.timeZone,
            }).format(new Date(session.startedAt))}{" "}
            · {session.data.title}
          </span>
          <ArrowUpRight size={16} aria-hidden />
        </button>
      ))}
      {rows.length < ids.length && (
        <p className="pg-meta">{t.missingHistory}</p>
      )}
    </div>
  );
}

export function Result({
  review,
  library,
  history,
  program,
  selected,
  stale,
  busy,
  ready,
  choose,
  recompute,
  onSource,
  edit,
  settings,
}: Props) {
  const { request, preview } = review,
    { draft, days, issues, patches } = preview;
  const lang = request.locale,
    t = plannerText[lang],
    s = scheduleText[lang],
    lib = libraryText[lang],
    b = builderText[lang];
  const exercises = new Map(library.exercises.map((x) => [x.id, x]));
  const index = new Map(history.map((row) => [row.id, row]));
  const labels = new Map<string, string>(),
    items = new Map<string, PlanItem>();
  days.forEach((day, i) => labels.set(day.dayId, s.day + " " + (i + 1)));
  for (const block of (draft ?? program?.plan)?.blocks ?? []) {
    for (const day of block.days) {
      labels.set(
        day.id,
        [block.name, day.name, day.weekday ? b.weekdays[day.weekday - 1] : null]
          .filter(Boolean)
          .join(" · "),
      );
      for (const item of day.items) items.set(item.id, item);
    }
  }
  const blocked = issues.filter((x) => x.blocking),
    notes = issues.filter((x) => !x.blocking);
  const issueList = (rows: PlannerIssue[]) =>
    rows.length > 0 && (
      <ul className="pg-issues">
        {rows.map((row, i) => {
          const missing =
            row.exerciseId &&
            ["preferredEquipment", "equipment", "alternative"].includes(
              row.code,
            )
              ? missingEquipment(
                  request,
                  library,
                  exercises.get(row.exerciseId)?.equipment ?? [],
                ).map((key) => message(lib.equipmentNames, key))
              : [];
          const context = [
            row.dayId && labels.get(row.dayId),
            row.exerciseId &&
              (exercises.get(row.exerciseId)?.[lang].name ?? s.unknown),
            row.muscle && message(lib.muscles, row.muscle),
          ].filter(Boolean);
          return (
            <li
              key={i}
              data-planner-issue={row.code}
              data-blocking={row.blocking}
            >
              {context.length > 0 && <strong>{context.join(" · ")}</strong>}
              {(!missing.length || row.code === "alternative") &&
                message(t.issue, row.code)}
              {missing.length > 0 && (
                <p data-planner-missing>
                  {row.code === "preferredEquipment"
                    ? t.preferredGear
                    : t.missingGear}{" "}
                  · {missing.join(", ")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  return (
    <div className="pg-stack" data-planner-result>
      <Panel className="pg-stack">
        <div className="pg-row">
          <h2 tabIndex={-1}>{program ? t.analysis : t.proposed}</h2>
          <Button variant="outline" onClick={settings} data-planner-change>
            <ArrowUp size={16} />
            {t.change}
          </Button>
        </div>
        <p className="pg-meta">
          {preview.ruleVersion} · {t.history} {preview.historyCount} ·{" "}
          {t.catalog} {library.exercises.length}
        </p>
        <div className="pg-facts">
          <span>
            {t[request.goal]} · {t[request.experience]}
          </span>
          <span>
            {t.frequency} · {request.frequency}
          </span>
          <span>
            {request.minutes} {t.min}
          </span>
        </div>
        {stale ? (
          <p className="pg-alert" role="status" data-planner-stale>
            {t.stale}
          </p>
        ) : (
          <>
            {blocked.length > 0 ? (
              <div className="pg-alert">
                <h3>
                  <CircleAlert size={18} />
                  {t.blocked}
                </h3>
                {issueList(blocked)}
                <p>
                  {t.noDraft} {program && !patches.length && t.noSolution}
                </p>
              </div>
            ) : (
              draft && (
                <p className="pg-ok">
                  <Check size={18} />
                  {t.clear}
                </p>
              )
            )}
            {notes.length > 0 && (
              <div>
                <h3>{t.info}</h3>
                {issueList(notes)}
              </div>
            )}
          </>
        )}
        <p className="pg-meta">
          {t.estimate} {t.template}
        </p>
      </Panel>
      {program && (
        <section className="pg-stack" data-planner-patches>
          <h3>
            <ListChecks size={20} />
            {t.changes} · {patches.length}
          </h3>
          {!patches.length ? (
            <p className="pg-meta">{t.noPatches}</p>
          ) : (
            <>
              <p className="pg-meta">{t.choose}</p>
              {patches.map((p) => {
                const active = selected.includes(p.id);
                const label = message(t.patch, p.reason);
                return (
                  <Panel
                    key={p.id}
                    className="pg-stack pg-patch"
                    data-planner-patch={p.id}
                    data-reason={p.reason}
                    data-selected={active}
                  >
                    <div>
                      <p className="pg-meta">{labels.get(p.dayId)}</p>
                      <h3>{label}</h3>
                    </div>
                    <div className="pg-pair">
                      <div data-planner-before>
                        <b>{t.before}</b>
                        <Position
                          item={p.before}
                          exercises={exercises}
                          lang={lang}
                          unit={request.unit}
                        />
                      </div>
                      <div data-planner-after>
                        <b>{t.after}</b>
                        <Position
                          item={p.after}
                          exercises={exercises}
                          lang={lang}
                          unit={request.unit}
                        />
                      </div>
                    </div>
                    {p.before.exerciseId !== p.after.exerciseId && (
                      <p className="pg-meta">{t.replacement}</p>
                    )}
                    <div className="pg-row">
                      <label className="pg-toggle">
                        <input
                          type="checkbox"
                          disabled={busy}
                          data-planner-select={p.id}
                          checked={active}
                          onChange={() => choose(p.id)}
                        />
                        {t.toggle}
                        <span className="sr-only">
                          {" "}
                          · {labels.get(p.dayId)} · {label} ·{" "}
                          {exercises.get(p.before.exerciseId)?.[lang].name}
                        </span>
                      </label>
                      <span className="pg-meta">
                        {t.dayEstimate} · {duration(p.secondsDelta, lang, true)}
                      </span>
                    </div>
                  </Panel>
                );
              })}
              <div className="pg-actions">
                <p aria-live="polite">
                  {t.selected} · {selected.length} / {patches.length}
                </p>
                <Button
                  variant={stale ? "primary" : "outline"}
                  data-planner-recompute
                  disabled={busy || !stale}
                  onClick={recompute}
                >
                  <RotateCw size={17} />
                  {t.recompute}
                </Button>
              </div>
            </>
          )}
        </section>
      )}
      {!stale && days.length > 0 && (
        <section className="pg-stack" data-planner-days>
          <h3>{t.draft}</h3>
          <div className="pg-days">
            {days.map((day) => (
              <Panel
                key={day.dayId}
                className="pg-stack"
                data-planner-day={day.dayId}
              >
                <div className="pg-row">
                  <h3>{labels.get(day.dayId)}</h3>
                  {day.seconds > 0 && (
                    <span className="pg-clock">
                      {day.picks.length ? (
                        <span className="sr-only">{t.dayEstimate} · </span>
                      ) : (
                        t.minimum + " · "
                      )}
                      {duration(day.seconds, lang)}
                    </span>
                  )}
                </div>
                {!day.picks.length && <p className="pg-meta">{t.noPicks}</p>}
                {day.picks.map((pick) => {
                  const item = draft && items.get(pick.itemId);
                  return (
                    <div key={pick.itemId} data-planner-pick={pick.exerciseId}>
                      {item ? (
                        <Position
                          {...{ item, exercises, lang }}
                          unit={request.unit}
                        />
                      ) : (
                        <strong>
                          {exercises.get(pick.exerciseId)?.[lang].name ??
                            s.unknown}
                        </strong>
                      )}
                      <p className="pg-why">
                        {pick.reasons
                          .map((reason) => message(t.reason, reason))
                          .join(" · ")}
                      </p>
                      <Evidence
                        {...{ lang, index, onSource }}
                        ids={pick.sessionIds}
                      />
                    </div>
                  );
                })}
              </Panel>
            ))}
          </div>
        </section>
      )}
      <Panel className="pg-actions">
        <p className="pg-meta">
          {ready
            ? t.previewOnly
            : stale
              ? t.stale
              : !draft
                ? t.noDraft
                : t.selectedNone}
        </p>
        <Button data-planner-edit disabled={!ready || busy} onClick={edit}>
          {t.edit}
          <ArrowRight size={18} />
        </Button>
      </Panel>
    </div>
  );
}
