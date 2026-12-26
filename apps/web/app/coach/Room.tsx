import {
  BookOpen,
  ChartNoAxesColumn,
  ChevronDown,
  LockKeyhole,
} from "lucide-react";
import { useState } from "react";
import type { CoachAssignment, CoachRoom, Profile } from "@enix/api-client";
import {
  coachText,
  builderText,
  scheduleText,
  libraryText,
  type Locale,
} from "@enix/i18n";
import { Panel, Button } from "@enix/ui";
import { duration, message, goalRows } from "../planner/plannerModel";
import {
  activity,
  civilDay,
  hasSetDetails,
  workoutOrder,
  type Begin,
} from "./coachModel";
import { SetDetails } from "./SetDetails";
import { stamp, Scopes, Identity } from "./Book";
import { Proposal, Upcoming } from "./Proposal";

function Contents({
  assignment,
  locale,
}: {
  assignment: CoachAssignment;
  locale: Locale;
}) {
  const { plan, exercises } = assignment,
    s = scheduleText[locale],
    t = coachText[locale];
  const names = new Map(exercises.map((x) => [x.exerciseId, x[locale]]));
  return (
    <details>
      <summary data-coach-details>
        {t.details}
        <ChevronDown size={17} />
      </summary>
      <div className="cw-stack">
        <p className="cw-sub">
          {t.frozen} {s[plan.mode]} · {s[plan.unit]}
        </p>
        {plan.blocks.map((block, bi) => (
          <div key={block.id} className="cw-stack cw-inset">
            <strong>
              {block.name === s.block + " " + (bi + 1)
                ? ""
                : s.block + " " + (bi + 1) + " · "}
              <bdi>{block.name}</bdi>
            </strong>
            {!!block.priorities.length && (
              <p>
                {s.priority} ·{" "}
                {block.priorities
                  .map((p) => message(libraryText[locale].muscles, p))
                  .join(", ")}
              </p>
            )}
            <p className="cw-sub">
              {block.weeks
                .map(
                  (week, i) =>
                    s.week +
                    " " +
                    (i + 1) +
                    " · " +
                    (week.weightDeltaPct > 0 ? "+" : "") +
                    week.weightDeltaPct +
                    "%" +
                    (week.deload ? " · " + s.deload : ""),
                )
                .join(" / ")}
            </p>
            {block.days.map((day, index) => (
              <div key={day.id} className="cw-stack cw-row">
                <strong>
                  {day.weekday
                    ? builderText[locale].weekdays[day.weekday - 1]
                    : s.day + " " + (index + 1)}{" "}
                  · <bdi>{day.name}</bdi>
                </strong>
                {day.items.map((item) => (
                  <div key={item.id} className="cw-notes">
                    <strong>{names.get(item.exerciseId) ?? s.unknown}</strong>
                    {item.alternativeId && (
                      <p className="cw-sub">
                        {s.alternate} ·{" "}
                        {names.get(item.alternativeId) ?? s.unknown}
                      </p>
                    )}
                    <p className="cw-sub">
                      {s.progression} ·{" "}
                      {message(s.strategy, item.strategy, s.strategy.custom)} ·{" "}
                      {s.rest} {duration(item.restSeconds, locale)}
                      {item.group > 0 && " · " + s.group + " " + item.group}
                    </p>
                    {goalRows(item.sets, locale, plan.unit).map((row, idx) => (
                      <p key={idx}>
                        {row.count} × {row.title}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}
type Props = {
  profile: Profile;
  room: CoachRoom;
  begin: Begin;
  focusWorkout: string | null;
  reload: (silent: boolean) => void;
};

function Results({ room, profile, begin, focusWorkout, reload }: Props) {
  const { locale } = profile,
    t = coachText[locale],
    s = scheduleText[locale],
    stats = activity(room),
    order = workoutOrder(room.workouts);
  const { link } = room;
  const [expanded, expand] = useState<string | null>(focusWorkout);
  return (
    <Panel className="cw-stack" data-coach-stats>
      <h2>
        <ChartNoAxesColumn size={20} />
        {t.progress}
      </h2>
      {!stats.sessions ? (
        <p className="cw-sub">{t.sessionsEmpty}</p>
      ) : (
        <>
          <dl className="cw-metrics">
            <div>
              <dt>{t.sessions}</dt>
              <dd>{stats.sessions}</dd>
            </div>
            <div>
              <dt>{t.done}</dt>
              <dd>
                {stats.completed} <small>/ {stats.planned}</small>
              </dd>
            </div>
            <div>
              <dt>{t.reps}</dt>
              <dd>{stats.reps}</dd>
            </div>
          </dl>
          <p className="cw-sub">{t.facts}</p>
          {room.workouts.map((w) => {
            const a = room.assignments.find((row) => row.id === w.assignmentId);
            if (!a) return null;
            const ordinal = order.get(w.id);
            const comments = room.messages.filter((m) => m.workoutId === w.id);
            return (
              <details
                key={w.id}
                className="cw-workout"
                data-coach-workout={w.id}
                open={expanded === w.id}
              >
                <summary
                  data-coach-session
                  onClick={(event) => {
                    event.preventDefault();
                    expand(expanded === w.id ? null : w.id);
                  }}
                >
                  <span className="cw-notes">
                    <strong>
                      <time dateTime={w.date}>{civilDay(w.date, locale)}</time>{" "}
                      · <bdi>{a.name}</bdi>
                    </strong>
                    {ordinal && (
                      <span data-coach-ordinal>
                        {t.ordinal
                          .replace("{index}", String(ordinal.index))
                          .replace("{total}", String(ordinal.total))}
                      </span>
                    )}
                    <span className="cw-sub">
                      {t.done} {w.completedSets} / {w.plannedSets} · {t.reps}{" "}
                      {w.reps}
                    </span>
                  </span>
                  <ChevronDown size={18} />
                </summary>
                <div className="cw-stack">
                  <p className="cw-sub">
                    {t.assignmentVersion} {a.version} · {s[w.unit]} ·{" "}
                    {t.planned} {w.plannedSets}
                  </p>
                  {expanded === w.id &&
                    link.asCoach &&
                    profile.entitlements?.trainer &&
                    hasSetDetails(link) && (
                      <SetDetails
                        key={[
                          room.userId,
                          link.id,
                          room.revision,
                          w.id,
                          w.assignmentId,
                          w.revision,
                          w.unit,
                        ].join("/")}
                        {...{ room, locale, reload }}
                        assignment={a}
                        workout={w}
                      />
                    )}
                  {link.feedback && (
                    <>
                      <strong>{t.comments}</strong>
                      {!comments.length && (
                        <p className="cw-sub">{t.noMessages}</p>
                      )}
                      {comments.map((m) => (
                        <div
                          key={m.id}
                          data-coach-message={m.id}
                          className="cw-inset cw-notes"
                        >
                          <p className="cw-sub">
                            {m.byCoach ? t.asCoach : t.asClient} ·{" "}
                            <time dateTime={m.at}>{stamp(m.at, profile)}</time>
                          </p>
                          <p dir="auto">{m.text}</p>
                        </div>
                      ))}
                      <div className="cw-actions">
                        <Button
                          data-coach-comment
                          variant="outline"
                          onClick={() =>
                            begin({
                              action: "comment",
                              id: link.id,
                              workoutId: w.id,
                              version: w.revision,
                            })
                          }
                        >
                          {t.write}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </details>
            );
          })}
        </>
      )}
    </Panel>
  );
}

export function Room({ profile, room, begin, focusWorkout, reload }: Props) {
  const { locale } = profile,
    t = coachText[locale];
  const { link, assignments } = room,
    { asCoach, id } = link;
  return (
    <div data-coach-room={id} className="cw-stack">
      <Panel className="cw-stack">
        <div className="cw-between">
          <Identity {...{ link, locale }} />
          <Scopes {...{ link, locale }} />
        </div>
        <p className="cw-sub">
          {t.privacy} {t.limits}
        </p>
        <div className="cw-actions">
          {!asCoach && (
            <Button
              variant="outline"
              data-coach-permissions
              onClick={() => begin({ action: "permissions", id })}
            >
              <LockKeyhole size={17} />
              {t.actions.permissions}
            </Button>
          )}
          <Button
            variant="quiet"
            data-coach-revoke
            onClick={() => begin({ action: "revoke", id })}
          >
            {t.actions.revoke}
          </Button>
        </div>
      </Panel>
      <div className={link.results ? "cw-columns" : "cw-stack"}>
        <Panel className="cw-stack">
          <div className="cw-between">
            <h2>
              <BookOpen size={19} />
              {t.assignments}
              <span className="cw-badge">{assignments.length}</span>
            </h2>
            {asCoach && (
              <Button
                data-coach-assign
                onClick={() => begin({ action: "assign", id })}
              >
                {t.assign}
              </Button>
            )}
          </div>
          {!assignments.length && (
            <p className="cw-sub">{t.emptyAssignments}</p>
          )}
          {assignments.map((a) => {
            const pending = room.proposals.find((p) => p.assignmentId === a.id);
            const future = room.upcoming.filter(
              (slot) => slot.assignmentId === a.id,
            );
            return (
              <div
                key={a.id}
                className="cw-row cw-stack"
                data-coach-assignment={a.id}
              >
                <div className="cw-notes">
                  <span className="cw-accent">
                    {a.taken ? t.taken : t.awaiting} · {t.assignmentVersion}{" "}
                    {a.version}
                  </span>
                  <h3>
                    <bdi>{a.name}</bdi>
                  </h3>
                </div>
                <Contents assignment={a} {...{ locale }} />
                {a.taken && future.length > 0 && (
                  <Upcoming assignment={a} slots={future} locale={locale} />
                )}
                {pending && (
                  <Proposal
                    proposal={pending}
                    assignment={a}
                    slots={future}
                    {...{ locale, asCoach, begin }}
                  />
                )}
                {asCoach &&
                  a.taken &&
                  !pending &&
                  (future.length ? (
                    <Button
                      data-coach-propose
                      variant="outline"
                      onClick={() => begin({ action: "propose", id: a.id })}
                    >
                      {t.change}
                    </Button>
                  ) : (
                    <p className="cw-sub">{t.end}</p>
                  ))}
                {!asCoach &&
                  (!a.taken ? (
                    <Button
                      data-coach-take
                      onClick={() => begin({ action: "take", id: a.id })}
                    >
                      {t.actions.take}
                    </Button>
                  ) : (
                    a.copyId && (
                      <a
                        data-coach-copy={a.copyId}
                        className="cw-link"
                        href={"#plans/" + a.copyId}
                      >
                        {t.copy}
                      </a>
                    )
                  ))}
              </div>
            );
          })}
        </Panel>
        {link.results && (
          <Results {...{ profile, room, begin, focusWorkout, reload }} />
        )}
      </div>
    </div>
  );
}
