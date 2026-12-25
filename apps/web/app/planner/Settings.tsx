import { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  Dumbbell,
  ListFilter,
  SlidersHorizontal,
} from "lucide-react";
import { builderText, libraryText, plannerText, type Locale } from "@enix/i18n";
import type { Library, ProgramView } from "@enix/api-client";
import { Panel, Button, Field } from "@enix/ui";
import { timeZones } from "../account/calendar";
import { firstDate, lastDate } from "../programs/builderModel";
import {
  days,
  message,
  preferenceLimit,
  toggle,
  type Failure,
  type PlannerForm,
} from "./plannerModel";

type SettingsProps = {
  form: PlannerForm;
  change: (patch: Partial<PlannerForm>) => void;
  lang: Locale;
  library: Library;
  program: ProgramView | null;
  error: Failure | null;
};

function Checks({
  label,
  options,
  checked,
  select,
  attr,
  limit,
}: {
  label: string;
  options: Record<string, string>;
  checked: string[];
  select: (keys: string[]) => void;
  attr: "priority" | "movement" | "equipment";
  limit?: number;
}) {
  return (
    <fieldset className="pg-checks">
      <legend>
        {label}
        {limit && " · " + checked.length + " / " + limit}
      </legend>
      <div>
        {Object.entries(options).map(([key, title]) => {
          if (key === "none") return null;
          const active = checked.includes(key);
          return (
            <label key={key}>
              <input
                {...{ ["data-planner-" + attr]: key }}
                type="checkbox"
                checked={active}
                disabled={!!limit && checked.length >= limit && !active}
                onChange={() => select(toggle(checked, key))}
              />
              {title}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function Filters({ form, change, lang, library }: SettingsProps) {
  const t = plannerText[lang],
    lib = libraryText[lang];
  const [query, search] = useState("");
  const [limit, extend] = useState(12);
  const matches = library.exercises.filter((x) =>
    [x.ru.name, x.en.name].some((name) =>
      name.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  return (
    <Panel className="pg-filter">
      <details data-planner-filters>
        <summary>
          <ListFilter size={19} />
          <span>{t.filters}</span>
          <ChevronDown size={18} />
        </summary>
        <div className="pg-stack">
          <Checks
            attr="movement"
            label={t.movements}
            options={{ ...lib.movements, pull: t.allPulls }}
            checked={form.excludedMovements}
            select={(excludedMovements) => change({ excludedMovements })}
          />
          <p className="pg-meta">{t.limits}</p>
          <Field
            type="search"
            autoComplete="off"
            data-planner-search
            label={lib.search}
            placeholder={lib.find}
            value={query}
            onChange={(event) => {
              search(event.target.value);
              extend(12);
            }}
          />
          <div className="pg-pool">
            {matches.slice(0, limit).map((x) => {
              const title = x[lang].name;
              const prefer = form.preferredIds.includes(x.id),
                exclude = form.excludedIds.includes(x.id);
              return (
                <div key={x.id} className="pg-exercise">
                  <div>
                    <strong>{title}</strong>
                    <p className="pg-meta">
                      {x.equipment
                        .map((k) => message(lib.equipmentNames, k))
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="pg-buttons">
                    <button
                      type="button"
                      aria-label={t.prefer + " · " + title}
                      data-planner-prefer={x.id}
                      disabled={
                        !prefer && form.preferredIds.length >= preferenceLimit
                      }
                      aria-pressed={prefer}
                      onClick={() =>
                        change({
                          preferredIds: toggle(form.preferredIds, x.id),
                        })
                      }
                    >
                      {t.prefer}
                    </button>
                    <button
                      type="button"
                      aria-label={t.exclude + " · " + title}
                      data-planner-exclude={x.id}
                      disabled={
                        !exclude && form.excludedIds.length >= preferenceLimit
                      }
                      aria-pressed={exclude}
                      onClick={() =>
                        change({ excludedIds: toggle(form.excludedIds, x.id) })
                      }
                    >
                      {t.exclude}
                    </button>
                  </div>
                </div>
              );
            })}
            {!matches.length && <p className="pg-meta">{lib.noMatches}</p>}
          </div>
          {matches.length > limit && (
            <Button variant="outline" onClick={() => extend(limit + 12)}>
              {t.more}
            </Button>
          )}
        </div>
      </details>
      <p className="pg-meta">
        {t.prefer} · {form.preferredIds.length}　{t.exclude} ·{" "}
        {form.excludedIds.length}　{t.movements} ·{" "}
        {form.excludedMovements.length}
      </p>
    </Panel>
  );
}

function Schedule({ form, change, program, lang, error }: SettingsProps) {
  const t = plannerText[lang],
    b = builderText[lang],
    fixed = form.mode === "fixed";
  const zones = useMemo(() => timeZones(form.timeZone), [form.timeZone]);
  return (
    <>
      <h2>
        <CalendarDays size={20} />
        {b.settings}
      </h2>
      {program ? (
        <div className="pg-locked" data-planner-locked>
          <strong>{program.plan.name}</strong>
          <p>
            {b[form.mode]} · {form.startOn} · {form.timeZone} · {b[form.unit]}
          </p>
          <p>
            {fixed
              ? form.weekdays.map((k) => b.weekdays[k - 1]).join(", ")
              : t.cycle + " · " + form.cycleDays}
          </p>
          <p className="pg-meta">{t.locked}</p>
        </div>
      ) : (
        <fieldset className="segment">
          <legend>{b.mode}</legend>
          <div>
            {(["floating", "fixed"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-planner-mode={mode}
                aria-pressed={form.mode === mode}
                onClick={() => {
                  if (mode !== form.mode) change({ mode });
                }}
              >
                {b[mode]}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {fixed ? (
        !program && (
          <>
            <fieldset className="pg-checks pg-weekdays">
              <legend>
                {b.days} · {form.weekdays.length}
              </legend>
              <div>
                {days.map((value) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      data-planner-weekday={value}
                      aria-label={b.weekdays[value - 1]}
                      aria-describedby={
                        error === "weekdays" ? "pg-week-error" : undefined
                      }
                      aria-invalid={error === "weekdays"}
                      checked={form.weekdays.includes(value)}
                      onChange={() =>
                        change({ weekdays: toggle(form.weekdays, value) })
                      }
                    />
                    {b.weekdays[value - 1]}
                  </label>
                ))}
              </div>
            </fieldset>
            {error === "weekdays" && (
              <p id="pg-week-error" className="pg-alert">
                {t.errors.weekdays}
              </p>
            )}
            <p className="pg-meta">{t.fixedHelp}</p>
          </>
        )
      ) : (
        <>
          <div className="pg-fields">
            <label className="field">
              {t.frequency}
              <select
                data-planner-frequency
                value={form.frequency}
                onChange={(e) => change({ frequency: Number(e.target.value) })}
              >
                {days.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {!program && (
              <label className="field">
                {t.cycle}
                <select
                  data-planner-cycle
                  value={form.cycleDays}
                  onChange={(e) =>
                    change({ cycleDays: Number(e.target.value) })
                  }
                >
                  {days.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="pg-meta">{t.floatingHelp}</p>
        </>
      )}
      {!program && (
        <>
          <div className="pg-fields">
            <Field
              data-planner-date
              label={b.date}
              type="date"
              min={firstDate}
              max={lastDate}
              required
              aria-describedby={error === "date" ? "pg-date-error" : undefined}
              aria-invalid={error === "date"}
              value={form.startOn}
              onChange={(e) => change({ startOn: e.target.value })}
            />
            <label className="field">
              {b.unit}
              <select
                data-planner-unit
                value={form.unit}
                onChange={(e) =>
                  change({ unit: e.target.value === "lb" ? "lb" : "kg" })
                }
              >
                <option value="kg">{b.kg}</option>
                <option value="lb">{b.lb}</option>
              </select>
            </label>
          </div>
          {error === "date" && (
            <p id="pg-date-error" className="pg-alert">
              {t.errors.date}
            </p>
          )}
          <label className="field">
            {b.zone}
            <select
              value={form.timeZone}
              data-planner-zone
              onChange={(e) => change({ timeZone: e.target.value })}
            >
              {zones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  );
}

export function Settings(props: SettingsProps) {
  const { form, change, library, program, lang, error } = props,
    t = plannerText[lang],
    lib = libraryText[lang],
    b = builderText[lang];
  const gym = library.gyms.find((g) => g.id === form.gymId);
  return (
    <>
      <div className="pg-grid">
        <Panel className="pg-stack">
          <h2>
            <SlidersHorizontal size={20} />
            {t.settings}
          </h2>
          <label className="field">
            {t.goal}
            <select
              data-planner-goal
              value={form.goal}
              onChange={(event) =>
                change({
                  goal:
                    event.target.value === "hypertrophy"
                      ? "hypertrophy"
                      : "strength",
                })
              }
            >
              <option value="strength">{t.strength}</option>
              <option value="hypertrophy">{t.hypertrophy}</option>
            </select>
          </label>
          <div className="pg-fields">
            <label className="field">
              {t.experience}
              <select
                data-planner-experience
                value={form.experience}
                onChange={(event) =>
                  change({
                    experience:
                      event.target.value === "regular"
                        ? "regular"
                        : event.target.value === "experienced"
                          ? "experienced"
                          : "new",
                  })
                }
              >
                {(["new", "regular", "experienced"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t[k]}
                  </option>
                ))}
              </select>
            </label>
            <Field
              data-planner-minutes
              label={t.minutes}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-describedby="pg-minute-hint"
              aria-invalid={error === "minutes"}
              placeholder="10–180"
              value={form.minutes}
              onChange={(event) => change({ minutes: event.target.value })}
            />
            <p
              id="pg-minute-hint"
              className={error === "minutes" ? "pg-alert" : "pg-meta"}
            >
              {error === "minutes" ? t.errors.minutes : t.minuteLimit}
            </p>
          </div>
          <Schedule {...props} />
        </Panel>
        <Panel className="pg-stack">
          <h2>
            <Dumbbell size={21} />
            {t.resources}
          </h2>
          <label className="field">
            {lib.gym}
            <select
              data-planner-gym
              value={form.gymId ?? ""}
              onChange={(e) => change({ gymId: e.target.value || null })}
            >
              <option value="">{t.manual}</option>
              {library.gyms.map((g) => (
                <option value={g.id} key={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {gym ? (
            <p>
              {[
                ...new Set(
                  gym.items.map((item) =>
                    message(lib.equipmentNames, item.equipment),
                  ),
                ),
              ].join(" · ") || lib.equipmentNames.none}
            </p>
          ) : (
            <Checks
              attr="equipment"
              label={lib.equipment}
              options={lib.equipmentNames}
              checked={form.equipment}
              select={(equipment) => change({ equipment })}
            />
          )}
          <p className="pg-meta">{t.equipmentHint}</p>
          <Checks
            attr="priority"
            label={b.priority}
            options={lib.muscles}
            checked={form.priorities}
            select={(priorities) => change({ priorities })}
            limit={3}
          />
          <p className="pg-meta">
            {t.priorityHint} {program && t.priorityCheck}
          </p>
        </Panel>
      </div>
      <Filters {...props} />
    </>
  );
}
