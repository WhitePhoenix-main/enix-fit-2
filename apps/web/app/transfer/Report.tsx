import type { Exercise, ImportMapping, ImportReport } from "@enix/api-client";
import {
  transferText,
  scheduleText,
  libraryText,
  type Locale,
} from "@enix/i18n";
import { Panel } from "@enix/ui";
import {
  ArrowUpRight,
  ChevronDown,
  ClipboardCheck,
  ListChecks,
} from "lucide-react";
import { counts, dateLabel, setText } from "./transferModel";

type Props = {
  locale: Locale;
  exercises: Exercise[];
  mappings: ImportMapping[];
};
function matched({ exercises, mappings, locale }: Props) {
  const lib = libraryText[locale],
    t = transferText[locale];
  const labels = new Map(
    exercises.map((row) => [
      row.id,
      row[locale].name +
        (row.custom ? " · " + t.personal : "") +
        " · " +
        lib.loads[row.load as keyof typeof lib.loads],
    ]),
  );
  const names = new Map(mappings.map((row) => [row.name, row.exerciseId]));
  return { labels, names };
}
export function Matching({
  movements,
  disabled,
  choose,
  ...props
}: Props & {
  movements: string[];
  disabled: boolean;
  choose: (name: string, exerciseId: string) => void;
}) {
  const { locale } = props,
    t = transferText[locale];
  const { labels, names } = matched(props);
  return (
    <Panel className="tf-stack">
      <h2>
        <ListChecks size={20} />
        {t.match}
      </h2>
      <div className="tf-notes">
        <p className="tf-sub">{t.matchHint}</p>
        <a className="tf-link" href="#library">
          {t.library}
          <ArrowUpRight size={16} />
        </a>
      </div>
      <p>{t.verifyLoad}</p>
      <div className="tf-matches">
        {movements.map((name, index) => {
          const value = names.get(name) ?? "";
          return (
            <div key={name} className="tf-notes">
              <label className="field">
                <bdi>
                  {index + 1}. {name || t.missingName}
                </bdi>
                <select
                  value={value}
                  data-transfer-mapping={index}
                  disabled={disabled}
                  onChange={(event) => choose(name, event.target.value)}
                >
                  <option value="">{t.notMapped}</option>
                  {Array.from(labels, ([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {value && (
                <p className="tf-sub">
                  <bdi>{labels.get(value)}</bdi>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

export function Report({
  report,
  finished,
  ...props
}: Props & { report: ImportReport; finished: boolean }) {
  const { locale } = props,
    t = transferText[locale],
    s = scheduleText[locale],
    summary = counts(report);
  const { labels, names } = matched(props);
  const titles = new Map(
    props.exercises.map((row) => [row.id, row[locale].name]),
  );
  const statuses = finished
    ? (["imported", "duplicate", "invalid"] as const)
    : (["ready", "duplicate", "invalid"] as const);
  return (
    <div data-transfer-report className="tf-stack">
      <Panel className="tf-stack">
        <div className="tf-notes">
          <h2 data-transfer-finished={finished ? "" : undefined}>
            <ClipboardCheck size={20} />
            {finished ? t.finished : t.review}
          </h2>
          <p className="tf-sub">
            {t.formatsList[report.format]} · {s[report.unit]} ·{" "}
            {report.timeZone}
          </p>
        </div>
        <dl className="tf-counts">
          {statuses.map((key) => (
            <div key={key}>
              <dt>{t.status[key]}</dt>
              <dd data-transfer-count={key}>{summary[key]}</dd>
            </div>
          ))}
        </dl>
        <div className="tf-notes">
          <p>{t[report.format]}</p>
          {report.format !== "enix" && <p className="tf-sub">{t.weightRule}</p>}
          <p className="tf-sub">{t.excluded}</p>
          {!finished && !summary.ready && <strong>{t.zero}</strong>}
        </div>
        {!!report.issues.length && (
          <>
            <h3 id="tf-file-issues">
              {t.issues} · {report.issues.length}
            </h3>
            <ul
              className="tf-issues"
              aria-labelledby="tf-file-issues"
              tabIndex={report.issues.length > 4 ? 0 : undefined}
            >
              {report.issues.map((row, index) => (
                <li
                  data-transfer-issue={row.line}
                  data-code={row.code}
                  key={index}
                >
                  <strong>
                    {t.row} {row.line}
                  </strong>{" "}
                  · {t.issue[row.code]}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <Panel className="tf-stack">
        <h2>
          {t.sessions} · {report.workouts.length}
        </h2>
        {!report.workouts.length && <p className="tf-sub">{t.emptyReport}</p>}
        {report.workouts.map((workout, i) => (
          <details
            key={workout.line + "-" + i}
            data-transfer-workout={workout.line}
            data-status={workout.status}
          >
            <summary data-transfer-details>
              <span className="tf-notes">
                <span className="tf-kicker">
                  {t.statusOne[workout.status]} · {t.row} {workout.line}
                </span>
                <strong>
                  <bdi>{workout.title || t.untitled}</bdi>
                </strong>
                <span className="tf-sub">
                  <time dateTime={workout.startedAt ?? undefined}>
                    {dateLabel(workout.startedAt, report.timeZone, locale)}
                  </time>{" "}
                  · {t.allSets} {workout.sets.length}
                </span>
              </span>
              <ChevronDown size={18} />
            </summary>
            {workout.sets.length ? (
              <ol className="tf-sets">
                {workout.sets.map((row, index) => {
                  const mappedId = names.get(row.exercise) ?? "";
                  const label = labels.get(mappedId);
                  return (
                    <li
                      key={row.line + "-" + index}
                      data-transfer-set={row.line}
                      className="tf-notes"
                    >
                      <p className="tf-sub">
                        {t.row} {row.line}
                        {titles.get(mappedId) !== row.exercise && (
                          <>
                            {" "}
                            · <bdi>{row.exercise || t.missingName}</bdi>
                          </>
                        )}
                      </p>
                      {label && (
                        <strong>
                          <bdi>{label}</bdi>
                        </strong>
                      )}
                      <p>{setText(row, report.unit, locale)}</p>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="tf-sub">{t.emptySet}</p>
            )}
          </details>
        ))}
      </Panel>
    </div>
  );
}
