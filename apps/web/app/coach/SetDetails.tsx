import { useId, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  getCoachRoom,
  getCoachSetDetails,
  type CoachAssignment,
  type CoachPerformedSet,
  type CoachRoom,
  type CoachWorkout,
} from "@enix/api-client";
import {
  coachSetsText,
  libraryText,
  scheduleText,
  workoutText,
  type Locale,
} from "@enix/i18n";
import { Button } from "@enix/ui";
import { hasSetDetails } from "./coachModel";

type Props = {
  room: CoachRoom;
  assignment: CoachAssignment;
  workout: CoachWorkout;
  locale: Locale;
  reload: (silent: boolean) => void;
};
type Facts = "closed" | "loading" | "failed" | CoachPerformedSet[];

function Rows({
  assignment,
  workout,
  locale,
  rows,
}: Pick<Props, "assignment" | "workout" | "locale"> & {
  rows: CoachPerformedSet[];
}) {
  const t = coachSetsText[locale],
    w = workoutText[locale],
    s = scheduleText[locale];
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const names = new Map(
    assignment.exercises.map((x) => [x.exerciseId, x[locale]]),
  );
  const groups = new Map<number, CoachPerformedSet[]>();
  for (const row of rows) {
    const group = groups.get(row.position);
    if (group) group.push(row);
    else groups.set(row.position, [row]);
  }
  return (
    <div className="cw-stack cw-facts" data-coach-sets>
      <strong>{t.title}</strong>
      {Array.from(groups, ([position, sets]) => {
        const first = sets[0]!;
        return (
          <div key={position} className="cw-notes">
            <div className="cw-between">
              <strong>
                <bdi>
                  {position}. {names.get(first.exerciseId) ?? t.position}
                </bdi>
              </strong>
              <small className="cw-sub">
                {libraryText[locale].loads[first.load]}
              </small>
            </div>
            <ul>
              {sets.map((row) => (
                <li key={row.setNumber} data-coach-set={row.setNumber}>
                  <span className="cw-sub">
                    <span className="sr-only">{t.set} </span>
                    {row.setNumber} · {s[row.kind]}
                    {row.side !== "both" &&
                      " · " + (row.side === "left" ? w.leftSide : w.right)}
                  </span>
                  <strong>
                    {row.weight !== null &&
                      number.format(row.weight) + " " + s[workout.unit]}
                    {row.weight !== null && row.reps !== null && " × "}
                    {row.reps !== null &&
                      number.format(row.reps) + " " + w.reps}
                  </strong>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="cw-sub">{t.explanation}</p>
    </div>
  );
}

// Only the selected, expanded workout mounts this component. Its key covers the
// viewer, link, grant revision, assignment and workout revision. Nothing here
// goes into the persistent journal, the room snapshot or a shared query cache.
export function SetDetails({
  room,
  assignment,
  workout,
  locale,
  reload,
}: Props) {
  const t = coachSetsText[locale];
  const [facts, show] = useState<Facts>("closed");
  const active = facts === "loading" || Array.isArray(facts);
  const panel = useId();
  const {
    userId,
    revision: accessRevision,
    link: { id: linkId },
  } = room;
  const { id: workoutId, revision, assignmentId, unit } = workout;
  useLayoutEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    let checkTimer: number;
    let deadline: number;
    function stop() {
      controller.abort();
      window.clearTimeout(checkTimer);
      window.clearTimeout(deadline);
    }
    function hide() {
      if (signal.aborted) return;
      stop();
      flushSync(() => show("closed"));
    }
    function hideBackground() {
      if (document.hidden) hide();
    }
    function invalidate() {
      if (signal.aborted) return;
      stop();
      show("failed");
      reload(true);
    }
    // Guard even a hanging request. The deadline runs from the beginning of
    // the last access check, not from a possibly delayed response.
    deadline = window.setTimeout(invalidate, 5000);
    async function check(rows?: CoachPerformedSet[]) {
      const start = Date.now();
      const latest = await getCoachRoom(userId, linkId, signal);
      if (signal.aborted) return;
      if (document.hidden || !navigator.onLine) return hide();
      if (
        Date.now() - start >= 5000 ||
        !latest.link.asCoach ||
        !hasSetDetails(latest.link) ||
        latest.revision !== accessRevision ||
        !latest.workouts.some(
          (w) =>
            w.id === workoutId &&
            w.assignmentId === assignmentId &&
            w.unit === unit &&
            w.revision === revision,
        )
      )
        return invalidate();
      if (rows) show(rows);
      window.clearTimeout(deadline);
      deadline = window.setTimeout(
        invalidate,
        Math.max(0, 5000 - (Date.now() - start)),
      );
      checkTimer = window.setTimeout(
        () => void check().catch(invalidate),
        2500,
      );
    }
    document.addEventListener("visibilitychange", hideBackground);
    window.addEventListener("pagehide", hide);
    window.addEventListener("offline", hide);
    void getCoachSetDetails(
      {
        userId,
        linkId,
        accessRevision,
        workoutId,
        assignmentId,
        revision,
        unit,
      },
      signal,
    )
      // A response authorised before revocation may have been in flight.
      // Verify current access independently before the first paint.
      .then((rows) => {
        if (signal.aborted) return;
        return rows.length ? check(rows) : invalidate();
      })
      .catch(invalidate);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hideBackground);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("offline", hide);
    };
  }, [
    active,
    userId,
    linkId,
    accessRevision,
    workoutId,
    assignmentId,
    revision,
    unit,
    reload,
  ]);

  return (
    <div className="cw-notes">
      <Button
        variant="outline"
        aria-expanded={active}
        aria-controls={panel}
        data-coach-read-sets
        onClick={() => show(active ? "closed" : "loading")}
      >
        {active ? t.hide : t.show}
      </Button>
      <div id={panel} hidden={facts === "closed"}>
        {Array.isArray(facts) ? (
          <Rows {...{ assignment, workout, locale }} rows={facts} />
        ) : (
          facts !== "closed" && (
            <p className="cw-sub" role="status" data-coach-set-status={facts}>
              {facts === "loading" ? t.loading : t.unavailable}
            </p>
          )
        )}
      </div>
    </div>
  );
}
