import type {
  CoachBook,
  CoachCommand,
  CoachSlot,
  CoachEdit,
  CoachRoom,
  CoachLink,
  ProgramView,
} from "@enix/api-client";
import type { coachText } from "@enix/i18n";
export type Failure = keyof typeof coachText.ru.errors;
export type Intent =
  | { action: "invite" | "claim" }
  | {
      action:
        | "cancelInvite"
        | "accept"
        | "decline"
        | "cancel"
        | "revoke"
        | "permissions"
        | "assign"
        | "take"
        | "propose"
        | "approve"
        | "reject"
        | "withdraw"
        | "seen";
      id: string;
    }
  | { action: "comment"; id: string; workoutId: string; version: number };
export type Snapshot = { book: CoachBook; room: CoachRoom | null };
export type Draft = {
  alias: string;
  code: string;
  text: string;
  results: boolean;
  feedback: boolean;
  setDetails: boolean;
  programId: string;
  consent: boolean;
  slotId: string;
  goalId: string;
  revision: number;
  weight: string;
  min: string;
  max: string;
};
export type Side = "trainer" | "client";
export type Begin = (intent: Intent) => void;

// The API returns permitted workouts newest first. Number only those in this
// response, without requesting times, private workouts or additional details.
export function workoutOrder(
  workouts: Pick<CoachRoom["workouts"][number], "date" | "id">[],
) {
  const groups = new Map<string, string[]>();
  for (const { date, id } of workouts) {
    const ids = groups.get(date);
    if (ids) ids.push(id);
    else groups.set(date, [id]);
  }
  const numbers = new Map<string, { index: number; total: number }>();
  for (const ids of groups.values()) {
    if (ids.length === 1) continue;
    ids.forEach((id, i) =>
      numbers.set(id, { index: ids.length - i, total: ids.length }),
    );
  }
  return numbers;
}

// Missing flags on existing links never represent permission to view sets.
export function hasSetDetails(link: CoachLink) {
  return link.status === "active" && link.results && link.setDetails === true;
}

function visibleLink(link: CoachLink): CoachLink {
  return { ...link, setDetails: hasSetDetails(link) };
}

// Keep a trainer-side link only for declining a request or ending a former
// connection. Client-side access is independent of a trainer entitlement.
export function scopedBook(book: CoachBook, trainer: boolean): CoachBook {
  const clients = new Set(
    book.links.filter((row) => !row.asCoach).map((row) => row.id),
  );
  return {
    ...book,
    links: book.links.map((row) =>
      row.asCoach && !trainer
        ? {
            ...row,
            alias: "",
            results: false,
            feedback: false,
            setDetails: false,
          }
        : visibleLink(row),
    ),
    notices: trainer
      ? book.notices
      : book.notices.filter((n) => clients.has(n.linkId)),
  };
}
// Preserve the civil workout day, independently of the viewer's time zone.
export function civilDay(date: string, locale: "ru" | "en") {
  return new Date(date + "T00:00:00Z").toLocaleDateString(locale, {
    timeZone: "UTC",
    dateStyle: "medium",
  });
}
type Fields = Omit<CoachCommand, "operationId" | "baseRevision">;

export const numberFor = (link: CoachLink) =>
  String(Number.parseInt(link.id.slice(0, 8), 16) % 100000000).padStart(8, "0");

export function authorize(
  userId: string,
  linkId: string | null,
  book: CoachBook,
  room: CoachRoom | null,
): Failure | null {
  if (userId !== book.userId || (room && room.userId !== userId))
    return "access";
  if (!linkId) return room ? "missing" : null;
  const link = book.links.find((l) => l.id === linkId && l.status === "active");
  if (
    !room ||
    !link ||
    room.link.status !== "active" ||
    room.link.id !== linkId ||
    room.link.asCoach !== link.asCoach
  )
    return "missing";
  return room.revision !== book.revision ||
    link.results !== room.link.results ||
    link.feedback !== room.link.feedback ||
    hasSetDetails(link) !== hasSetDetails(room.link)
    ? "stale"
    : null;
}

// Scope changes must remove private rows even while a detail or dialog is open.
export function allowedRoom(room: CoachRoom): CoachRoom {
  const link = visibleLink(room.link);
  const assignments = room.assignments.map((a) =>
    link.asCoach ? { ...a, copyId: null } : a,
  );
  const workouts =
    link.status === "active" && link.results
      ? room.workouts.filter((row) =>
          assignments.some((a) => a.id === row.assignmentId && a.taken),
        )
      : [];
  const visible = new Set(workouts.map((w) => w.id));
  const messages =
    link.results && link.feedback
      ? room.messages.filter((m) => visible.has(m.workoutId))
      : [];
  return { ...room, link, assignments, workouts, messages };
}
export function activity(room: CoachRoom) {
  const count = { sessions: 0, planned: 0, completed: 0, reps: 0 };
  if (room.link.results)
    for (const w of room.workouts) {
      count.sessions++;
      count.planned += w.plannedSets;
      count.completed += w.completedSets;
      count.reps += w.reps;
    }
  return count;
}
export function goals(slot?: CoachSlot) {
  return (
    slot?.day.items.flatMap((item, i) =>
      item.sets.map((goal, index) => ({ goal, item, index, position: i })),
    ) ?? []
  );
}
export function selectedGoal(slot?: CoachSlot, goalId?: string) {
  const rows = goals(slot);
  const goal = goalId
    ? rows.find((row) => row.goal.id === goalId)?.goal
    : rows[0]?.goal;
  return {
    slotId: slot?.slotId ?? "",
    goalId: goal?.id ?? "",
    revision: slot?.programRevision ?? 0,
    weight: goal?.weight?.toString() ?? "",
    min: goal?.repsMin.toString() ?? "",
    max: goal?.repsMax.toString() ?? "",
  };
}
export function permissionLink(intent: Intent, room: CoachRoom | null) {
  return intent.action === "permissions" &&
    room?.link.id === intent.id &&
    room.link.status === "active" &&
    !room.link.asCoach
    ? room.link
    : null;
}
export function initial(intent: Intent, room: CoachRoom | null): Draft {
  const permission = permissionLink(intent, room);
  const first =
    intent.action === "propose"
      ? room?.upcoming.find((slot) => slot.assignmentId === intent.id)
      : undefined;
  return {
    alias: "",
    code: "",
    text: "",
    results: permission?.results ?? false,
    feedback: permission?.results === true && permission.feedback,
    setDetails: permission !== null && hasSetDetails(permission),
    programId: "",
    consent: false,
    ...selectedGoal(first),
  };
}
export function readEdit(
  slot: CoachSlot | undefined,
  draft: Draft,
): { edit: CoachEdit; error: null } | { edit: null; error: Failure } {
  const previous = goals(slot).find(
    (row) => row.goal.id === draft.goalId,
  )?.goal;
  if (
    !slot ||
    slot.programRevision !== draft.revision ||
    !previous ||
    draft.slotId !== slot.slotId
  )
    return { edit: null, error: "staleProposal" };
  const amount = draft.weight.trim().replace(",", ".");
  const weight = previous.weight === null ? null : Number(amount);
  if (
    weight !== null &&
    (!/^\d+(?:\.\d{1,3})?$/.test(amount) || weight > 49999.999)
  )
    return { edit: null, error: "weight" };
  const repsMin = Number(draft.min),
    repsMax = Number(draft.max);
  if (
    ![draft.min, draft.max].every((n) => /^\d{1,3}$/.test(n.trim())) ||
    repsMin < 1 ||
    repsMin > repsMax ||
    repsMax > 999
  )
    return { edit: null, error: "reps" };
  if (
    weight === previous.weight &&
    repsMin === previous.repsMin &&
    repsMax === previous.repsMax
  )
    return { edit: null, error: "unchanged" };
  return {
    edit: {
      slotId: slot.slotId,
      goalId: previous.id,
      programRevision: slot.programRevision,
      weight,
      repsMin,
      repsMax,
    },
    error: null,
  };
}
type Check = { fields: Fields; error: null } | { fields: null; error: Failure };
export function validate(
  intent: Intent,
  input: Draft,
  { book, room }: Snapshot,
  programs: ProgramView[] = [],
): Check {
  const { action } = intent;
  const id = "id" in intent ? intent.id : null;
  const base: Fields = {
    action,
    id,
    code: null,
    alias: null,
    results: null,
    feedback: null,
    programId: null,
    version: null,
    workoutId: null,
    text: null,
    edit: null,
  };
  const fail = (error: Failure = "stale"): Check => ({ fields: null, error });
  const ok = (patch: Partial<Fields> = {}): Check => ({
    fields: { ...base, ...patch },
    error: null,
  });
  const { results } = input,
    feedback = results && input.feedback;
  const link = book.links.find((l) => l.id === id);
  const connected = room?.link.status === "active" && room.link.id === id;
  const coach = room?.link.asCoach;
  switch (action) {
    case "invite":
    case "claim": {
      const alias = input.alias.trim();
      if (!alias || alias.length > 36 || /\p{Cc}/u.test(input.alias))
        return fail("alias");
      if (action === "invite")
        return book.invite ? fail("active") : ok({ alias });
      const code = input.code.trim();
      return /^[a-f0-9]{64}$/.test(code)
        ? ok({ alias, code, results, feedback })
        : fail("code");
    }
    case "cancelInvite":
      return book.invite?.id === id ? ok() : fail();
    case "accept":
    case "decline":
    case "cancel":
      return link?.status === "pending" &&
        link.asCoach === (action !== "cancel")
        ? ok()
        : fail();
    case "seen":
      return book.notices.some((n) => n.id === id && !n.seen) ? ok() : fail();
    case "revoke":
      return connected || (!room && link?.asCoach && link.status === "active")
        ? ok()
        : fail();
    case "permissions": {
      const current = permissionLink(intent, room);
      if (!current || authorize(book.userId, id, book, room)) return fail();
      const setDetails = results && input.setDetails === true;
      if (
        results === current.results &&
        feedback === current.feedback &&
        setDetails === hasSetDetails(current)
      )
        return fail("unchangedPermissions");
      return ok({ results, feedback, setDetails });
    }
    case "assign": {
      if (!connected || !coach) return fail();
      const selected = programs.find((p) => p.id === input.programId);
      if (!selected) return fail("program");
      return input.consent
        ? ok({ programId: selected.id, version: selected.version })
        : fail("consent");
    }
    case "take":
      return room &&
        !coach &&
        room.assignments.some((a) => a.id === id && !a.taken)
        ? ok()
        : fail();
    case "comment": {
      if (!connected || !room.link.results || !room.link.feedback)
        return fail();
      const { version, workoutId } = intent;
      if (
        !room.workouts.some((w) => w.id === workoutId && w.revision === version)
      )
        return fail("staleWorkout");
      const text = input.text.trim();
      return !text || text.length > 700 || /\p{Cc}/u.test(input.text)
        ? fail("text")
        : ok({ text, workoutId, version });
    }
    case "propose": {
      if (
        !room ||
        !coach ||
        !room.assignments.some((a) => a.id === id && a.taken)
      )
        return fail();
      if (room.proposals.some((p) => p.assignmentId === id))
        return fail("pending");
      const slot = room.upcoming.find(
        (slot) => slot.assignmentId === id && slot.slotId === input.slotId,
      );
      const change = readEdit(slot, input);
      return change.edit ? ok({ edit: change.edit }) : fail(change.error);
    }
    case "approve":
    case "reject":
    case "withdraw": {
      const proposal = room?.proposals.find((p) => p.id === id);
      if (!room || !proposal || coach !== (action === "withdraw"))
        return fail();
      if (
        action === "approve" &&
        (proposal.stale ||
          !room.upcoming.some(
            (slot) =>
              slot.assignmentId === proposal.assignmentId &&
              slot.slotId === proposal.edit.slotId &&
              slot.programRevision === proposal.edit.programRevision &&
              goals(slot).some(({ goal }) => goal.id === proposal.edit.goalId),
          ))
      )
        return fail("staleProposal");
      return ok();
    }
  }
}
export function command(fields: Fields, book: CoachBook): CoachCommand {
  const code =
    fields.action === "invite"
      ? Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("")
      : fields.code;
  return {
    ...fields,
    code,
    operationId: crypto.randomUUID(),
    baseRevision: book.revision,
  };
}
export function once(request: CoachCommand, book: CoachBook) {
  const { invite } = book;
  if (
    !invite ||
    request.action !== "invite" ||
    !request.code ||
    invite.alias !== request.alias ||
    book.revision !== request.baseRevision + 1
  )
    return null;
  return { code: request.code, id: invite.id };
}
export function failureOf(
  status: number,
  code?: string,
  action?: CoachCommand["action"],
): Failure {
  if (status === 403 && code === "feature_required") return "tier";
  if (status === 401 || status === 403 || code === "actor_changed")
    return "access";
  if (status === 404) return action === "claim" ? "invalidCode" : "missing";
  if (status === 409) {
    switch (code) {
      case "active_invite":
        return "active";
      case "already_assigned":
        return "assigned";
      case "private_exercise":
        return "personal";
      case "stale_program":
        return "staleProgram";
      case "stale_workout":
        return "staleWorkout";
      case "pending_proposal":
        return "pending";
      case "stale_proposal":
        return "staleProposal";
      default:
        return "stale";
    }
  }
  if (status === 400 || status === 413) return "invalid";
  return status === 429 ? "busy" : action ? "unconfirmed" : "failed";
}
export const refreshNeeded = (error: Failure | null) =>
  !!error &&
  (error.startsWith("stale") ||
    error === "missing" ||
    error === "active" ||
    error === "pending");
