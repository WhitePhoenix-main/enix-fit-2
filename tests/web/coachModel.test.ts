import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type {
  CoachBook,
  CoachLink,
  CoachEdit,
  CoachRoom,
  CoachProposal,
  CoachSlot,
} from "@enix/api-client";
import { coachText } from "@enix/i18n";
import { example } from "../fixtures/engine";
import { Book, Scopes } from "../../apps/web/app/coach/Book";
import { Room } from "../../apps/web/app/coach/Room";
import {
  activity,
  workoutOrder,
  allowedRoom,
  authorize,
  civilDay,
  command,
  failureOf,
  goals,
  initial,
  numberFor,
  once,
  permissionLink,
  readEdit,
  refreshNeeded,
  scopedBook,
  selectedGoal,
  validate,
  type Intent,
} from "../../apps/web/app/coach/coachModel";

const id = () => crypto.randomUUID();
const at = "2026-12-09T05:30:00Z";
test("same-day appointments are numbered within the permitted response without reordering it", () => {
  const workouts = [
    { date: "2026-12-09", id: "a" },
    { date: "2026-12-08", id: "b" },
    { date: "2026-12-09", id: "c" },
    { date: "2026-12-09", id: "d" },
  ];
  const order = workoutOrder(workouts);
  expect(workouts.map((w) => order.get(w.id))).toEqual([
    { index: 3, total: 3 },
    undefined,
    { index: 2, total: 3 },
    { index: 1, total: 3 },
  ]);
  expect(workoutOrder(workouts.slice(0, 2)).size).toBe(0);
});
function sample(asCoach = true, locale: "ru" | "en" = "ru") {
  const { profile, program, library } = example(locale),
    userId = profile.id;
  const link: CoachLink = {
    id: id(),
    asCoach,
    alias: "North",
    myAlias: "East",
    status: "active",
    results: true,
    feedback: true,
  };
  const book: CoachBook = {
    userId,
    revision: 7,
    links: [link],
    notices: [{ id: id(), linkId: link.id, kind: "comment", at, seen: false }],
    invite: null,
  };
  const assignmentId = id(),
    workoutId = id(),
    day = program.plan.blocks[0]!.days[0]!;
  const slot: CoachSlot = {
    assignmentId,
    slotId: id(),
    ordinal: 1,
    programRevision: 11,
    day,
  };
  const previous = day.items[0]!.sets[0]!;
  const edit: CoachEdit = {
    slotId: slot.slotId,
    goalId: previous.id,
    programRevision: 11,
    weight: 55,
    repsMin: 6,
    repsMax: 9,
  };
  const proposal: CoachProposal = {
    id: id(),
    assignmentId,
    edit,
    previous,
    stale: false,
  };
  const room: CoachRoom = {
    userId,
    revision: book.revision,
    link,
    assignments: [
      {
        id: assignmentId,
        name: program.plan.name,
        version: program.version,
        taken: true,
        copyId: asCoach ? null : id(),
        plan: program.plan,
        exercises: library.exercises.map((x) => ({
          exerciseId: x.id,
          ru: x.ru.name,
          en: x.en.name,
        })),
      },
    ],
    workouts: [
      {
        id: workoutId,
        assignmentId,
        revision: 5,
        date: "2026-12-09",
        unit: program.plan.unit,
        plannedSets: 2,
        completedSets: 3,
        reps: 18,
      },
    ],
    messages: [
      { id: id(), workoutId, byCoach: true, text: "<i>example</i>", at },
    ],
    proposals: [],
    upcoming: [slot],
  };
  return {
    profile,
    program,
    link,
    book,
    room,
    assignmentId,
    workoutId,
    slot,
    edit,
    proposal,
  };
}
const blank = initial({ action: "invite" }, null);

test("only the correct actor, current room and matching scopes may be shown", () => {
  const { book, room, link } = sample();
  const owner = book.userId;
  expect(authorize(owner, null, book, null)).toBeNull();
  expect(authorize(owner, link.id, book, room)).toBeNull();
  expect(authorize(id(), link.id, book, room)).toBe("access");
  expect(authorize(owner, link.id, book, { ...room, userId: id() })).toBe(
    "access",
  );
  expect(authorize(owner, id(), book, room)).toBe("missing");
  expect(authorize(owner, link.id, book, null)).toBe("missing");
  expect(authorize(owner, link.id, { ...book, links: [] }, room)).toBe(
    "missing",
  );
  expect(
    authorize(owner, link.id, book, { ...room, revision: book.revision + 1 }),
  ).toBe("stale");
  expect(
    authorize(owner, link.id, book, {
      ...room,
      link: { ...link, feedback: false },
    }),
  ).toBe("stale");
  expect(
    authorize(owner, link.id, book, {
      ...room,
      link: { ...link, asCoach: false },
    }),
  ).toBe("missing");
});
test("trainer invitation uses a fresh browser secret, single-use display and a shared eight-digit check", () => {
  const { book, link } = sample();
  expect(
    numberFor({ ...link, id: "0000000a-0000-4000-8000-000000000001" }),
  ).toBe("00000010");
  expect(
    numberFor({ ...link, id: "ffffffff-0000-4000-8000-000000000001" }),
  ).toBe("94967295");
  const intent = { action: "invite" } as const;
  for (const alias of ["", " ", "🎽".repeat(19), "a\tb"]) {
    expect(
      validate(intent, { ...blank, alias }, { book, room: null }).error,
    ).toBe("alias");
  }
  const { fields } = validate(
    intent,
    { ...blank, alias: "  North  " },
    { book, room: null },
  );
  const request = command(fields!, book);
  expect(request.alias).toBe("North");
  expect(request.results).toBeNull();
  expect(request.feedback).toBeNull();
  expect(request.baseRevision).toBe(book.revision);
  expect(/^[a-f0-9]{64}$/.test(request.code!)).toBe(true);
  expect(command(fields!, book).code === request.code).toBe(false);
  const issued = {
    ...book,
    revision: book.revision + 1,
    invite: { id: id(), alias: "North", expiresAt: at },
  };
  expect(once(request, issued)?.code === request.code).toBe(true);
  expect(
    once(request, { ...issued, revision: issued.revision + 1 }),
  ).toBeNull();
  expect(once(request, book)).toBeNull();
  expect(
    validate(intent, { ...blank, alias: "North" }, { book: issued, room: null })
      .error,
  ).toBe("active");
  expect(
    validate({ action: "cancelInvite", id: issued.invite.id }, blank, {
      book: issued,
      room: null,
    }).error,
  ).toBeNull();
});
test("client claim is closed by default, with independent opt-in for feedback after results", () => {
  const data = sample(false),
    intent = { action: "claim" } as const;
  const draft = initial(intent, data.room);
  expect(draft).toMatchObject({ alias: "", results: false, feedback: false });
  const complete = { ...draft, alias: "South", code: "a".repeat(64) };
  expect(validate(intent, { ...complete, code: "invalid" }, data).error).toBe(
    "code",
  );
  expect(
    validate(intent, { ...complete, feedback: true }, data).fields,
  ).toMatchObject({ id: null, results: false, feedback: false });
  expect(
    validate(intent, { ...complete, results: true, feedback: true }, data)
      .fields,
  ).toMatchObject({ results: true, feedback: true });
  const access = { action: "permissions", id: data.link.id } as const;
  expect(validate(access, initial(access, data.room), data).error).toBe(
    "unchangedPermissions",
  );
  expect(
    validate(access, { ...draft, feedback: true }, data).fields,
  ).toMatchObject({ results: false, feedback: false });
  const trainer = sample();
  expect(
    validate({ ...access, id: trainer.link.id }, draft, trainer).error,
  ).toBe("stale");
});
test("claim never requests set details, even if a different connection has access", () => {
  const sampleClient = sample(false);
  const room = {
    ...sampleClient.room,
    link: { ...sampleClient.link, setDetails: true },
  };
  const claim = { action: "claim" } as const;
  expect(permissionLink(claim, room)).toBeNull();
  const draft = initial(claim, room);
  expect(draft).toMatchObject({
    results: false,
    feedback: false,
    setDetails: false,
  });
  const input = {
    ...draft,
    code: "a".repeat(64),
    alias: "South",
    results: true,
    feedback: true,
    setDetails: true,
  };
  const verified = validate(claim, input, sampleClient);
  expect(verified.fields).toMatchObject({
    action: "claim",
    results: true,
    feedback: true,
  });
  expect(command(verified.fields!, sampleClient.book)).not.toHaveProperty(
    "setDetails",
  );
});
test("an active client can grant and revoke set details independently of feedback", () => {
  const data = sample(false);
  const intent = { action: "permissions", id: data.link.id } as const;
  const legacy = initial(intent, data.room);
  expect(legacy).toMatchObject({
    results: true,
    feedback: true,
    setDetails: false,
  });
  const change = validate(intent, { ...legacy, setDetails: true }, data);
  expect(change.fields).toMatchObject({
    results: true,
    feedback: true,
    setDetails: true,
  });
  const link = { ...data.link, feedback: false, setDetails: true };
  const granted = {
    book: { ...data.book, links: [link] },
    room: { ...data.room, link },
  };
  const current = initial(intent, granted.room);
  expect(current).toMatchObject({
    results: true,
    feedback: false,
    setDetails: true,
  });
  expect(validate(intent, current, granted).error).toBe("unchangedPermissions");
  expect(
    validate(intent, { ...current, setDetails: false }, granted).fields,
  ).toMatchObject({ results: true, feedback: false, setDetails: false });
  expect(
    validate(intent, { ...current, results: false, feedback: true }, granted)
      .fields,
  ).toMatchObject({ results: false, feedback: false, setDetails: false });
  expect(
    validate(intent, { ...current, feedback: true }, granted).fields,
  ).toMatchObject({ results: true, feedback: true, setDetails: true });
});
test("permission changes require a matching active client connection and revision", () => {
  const { book, room, link } = sample(false);
  const intent = { action: "permissions", id: link.id } as const;
  const draft = { ...initial(intent, room), feedback: false, setDetails: true };
  expect(
    validate(intent, draft, { room, book: { ...book, links: [] } }).error,
  ).toBe("stale");
  expect(
    validate(intent, draft, { room, book: { ...book, revision: 15 } }).error,
  ).toBe("stale");
  expect(
    validate(intent, draft, {
      room,
      book: { ...book, links: [{ ...link, asCoach: true }] },
    }).error,
  ).toBe("stale");
  const pending = { ...link, status: "pending" as const, setDetails: true };
  expect(permissionLink(intent, { ...room, link: pending })).toBeNull();
  expect(
    permissionLink(intent, { ...room, link: { ...link, id: id() } }),
  ).toBeNull();
  expect(initial(intent, { ...room, link: pending })).toMatchObject({
    setDetails: false,
  });
  expect(
    validate(intent, draft, { book, room: { ...room, link: pending } }).error,
  ).toBe("stale");
  const coach = sample(true);
  expect(
    permissionLink({ ...intent, id: coach.link.id }, coach.room),
  ).toBeNull();
  expect(validate({ ...intent, id: coach.link.id }, draft, coach).error).toBe(
    "stale",
  );
});
test("losing trainer access hides the trainer's grants but preserves client control in a separate connection", () => {
  const { book, link } = sample(true);
  const trainerLink = { ...link, setDetails: true };
  const clientLink = { ...trainerLink, asCoach: false, id: id() };
  const limited = scopedBook(
    { ...book, links: [trainerLink, clientLink] },
    false,
  );
  expect(limited.links[0]).toMatchObject({
    alias: "",
    results: false,
    setDetails: false,
  });
  expect(limited.links[1]).toEqual(clientLink);
  expect(trainerLink.setDetails).toBe(true);
});
test("stale scopes, a private result and a lost trainer entitlement never retain a detail grant", () => {
  const { book, room, link } = sample(true);
  const granted = { ...link, setDetails: true };
  const grantBook = { ...book, links: [granted] };
  const grantRoom = { ...room, link: granted };
  expect(authorize(book.userId, link.id, book, grantRoom)).toBe("stale");
  expect(authorize(book.userId, link.id, grantBook, room)).toBe("stale");
  expect(authorize(book.userId, link.id, grantBook, grantRoom)).toBeNull();
  expect(scopedBook(grantBook, false).links[0]).toMatchObject({
    results: false,
    setDetails: false,
  });
  expect(scopedBook(grantBook, true).links[0]).toMatchObject({
    results: true,
    setDetails: true,
  });
  const privateLink = { ...granted, results: false };
  expect(allowedRoom({ ...room, link: privateLink }).link).toMatchObject({
    setDetails: false,
  });
  expect(
    scopedBook({ ...book, links: [privateLink] }, true).links[0],
  ).toMatchObject({ setDetails: false });
  expect(allowedRoom(grantRoom).link).toMatchObject({ setDetails: true });
  expect(granted.setDetails).toBe(true);
});
test("only an entitled coach with a grant can request facts for an expanded assigned workout", () => {
  const { profile, link, room, workoutId } = sample(true);
  const render = (scope: CoachLink, trainer = true, expanded = true) =>
    renderToStaticMarkup(
      createElement(Room, {
        profile: trainer ? profile : { ...profile, entitlements: null },
        room: allowedRoom({ ...room, link: scope }),
        focusWorkout: expanded ? workoutId : null,
        begin: () => {},
        reload: () => {},
      }),
    );
  const granted = { ...link, feedback: false, setDetails: true };
  const view = render(granted);
  expect(view).toContain("data-coach-read-sets");
  expect(view).not.toContain("data-coach-sets");
  expect(render(link)).not.toContain("data-coach-read-sets");
  expect(render(granted, false)).not.toContain("data-coach-read-sets");
  expect(render(granted, true, false)).not.toContain("data-coach-read-sets");
  expect(render({ ...granted, results: false })).not.toContain(
    "data-coach-read-sets",
  );
  expect(render({ ...granted, asCoach: false })).not.toContain(
    "data-coach-read-sets",
  );
});
for (const locale of ["ru", "en"] as const) {
  test(
    locale +
      " scope badges distinguish active set access from results and pending claims",
    () => {
      const { link } = sample(false, locale);
      const render = (value: CoachLink) =>
        renderToStaticMarkup(createElement(Scopes, { locale, link: value }));
      const granted = { ...link, feedback: false, setDetails: true };
      expect(render(link)).toMatch(
        /data-coach-set-details-state[^>]*data-enabled="false"/,
      );
      expect(render(granted)).toMatch(
        /data-coach-set-details-state[^>]*data-enabled="true"/,
      );
      expect(render({ ...granted, results: false })).toMatch(
        /data-coach-set-details-state[^>]*data-enabled="false"/,
      );
      expect(render({ ...granted, status: "pending" })).not.toContain(
        "data-coach-set-details-state",
      );
    },
  );
}
test("pending requests can only be accepted or declined by the coach and cancelled by the client", () => {
  for (const asCoach of [true, false]) {
    const { book, link } = sample(asCoach);
    const pending: CoachLink = { ...link, status: "pending" };
    const snapshot = { book: { ...book, links: [pending] }, room: null };
    for (const action of ["accept", "decline", "cancel"] as const) {
      const valid = asCoach === (action !== "cancel");
      expect(validate({ action, id: link.id }, blank, snapshot).error).toBe(
        valid ? null : "stale",
      );
    }
    expect(
      validate({ action: "revoke", id: link.id }, blank, snapshot).error,
    ).toBe("stale");
  }
});
test("assignment requires explicit consent, freezes the version and only allows the intended client to take it", () => {
  const snapshot = sample(),
    { program, link, assignmentId } = snapshot;
  const intent = { action: "assign", id: link.id } as const;
  const draft = { ...blank, programId: program.id };
  expect(validate(intent, draft, snapshot, []).error).toBe("program");
  expect(validate(intent, draft, snapshot, [program]).error).toBe("consent");
  expect(
    validate(intent, { ...draft, consent: true }, snapshot, [program]).fields,
  ).toEqual({
    action: "assign",
    id: link.id,
    version: program.version,
    programId: program.id,
    results: null,
    feedback: null,
    text: null,
    workoutId: null,
    alias: null,
    code: null,
    edit: null,
  });
  const take = { action: "take", id: assignmentId } as const;
  expect(validate(take, blank, snapshot).error).toBe("stale");
  const client = sample(false);
  expect(
    validate({ ...take, id: client.assignmentId }, blank, client).error,
  ).toBe("stale");
  client.room.assignments[0]!.taken = false;
  expect(
    validate({ ...take, id: client.assignmentId }, blank, client).fields?.id,
  ).toBe(client.assignmentId);
});
test("projections count additional sets without a cap and strip client ids, unassigned workouts and withdrawn discussions", () => {
  const { room, link } = sample();
  room.assignments[0]!.copyId = id();
  room.workouts.push({ ...room.workouts[0]!, id: id(), assignmentId: id() });
  room.messages.push({ ...room.messages[0]!, id: id(), workoutId: id() });
  const allowed = allowedRoom(room);
  expect(allowed.assignments[0]!.copyId).toBeNull();
  expect(allowed.messages).toHaveLength(1);
  expect(activity(allowed)).toEqual({
    sessions: 1,
    planned: 2,
    completed: 3,
    reps: 18,
  });
  const privateThread = allowedRoom({
    ...room,
    link: { ...link, feedback: false },
  });
  expect(privateThread.workouts).toHaveLength(1);
  expect(privateThread.messages).toHaveLength(0);
  const privateHistory = allowedRoom({
    ...room,
    link: { ...link, results: false },
  });
  expect(privateHistory.workouts).toHaveLength(0);
  expect(privateHistory.messages).toHaveLength(0);
  expect(activity(privateHistory).sessions).toBe(0);
});
test("discussion is strictly scoped to an existing workout, its version, and a single line of plain text", () => {
  for (const asCoach of [false, true]) {
    const snapshot = sample(asCoach);
    const { room, workoutId, link } = snapshot;
    const intent: Intent = {
      action: "comment",
      id: link.id,
      workoutId,
      version: 5,
    };
    for (const text of [" ", "hi\nthere", "x".repeat(701), "a\t"]) {
      expect(validate(intent, { ...blank, text }, snapshot).error).toBe("text");
    }
    const input = { ...blank, text: "   Good form   " };
    expect(validate(intent, input, snapshot).fields).toMatchObject({
      text: "Good form",
      version: 5,
      workoutId,
    });
    expect(validate({ ...intent, version: 4 }, input, snapshot).error).toBe(
      "staleWorkout",
    );
    expect(
      validate({ ...intent, workoutId: id() }, input, snapshot).error,
    ).toBe("staleWorkout");
    room.link.feedback = false;
    expect(validate(intent, input, snapshot).error).toBe("stale");
  }
});
test("one proposed set uses the effective target and allows decimal comma without guessing a load", () => {
  const snapshot = sample();
  const { slot, assignmentId, room, proposal } = snapshot;
  const intent: Intent = { action: "propose", id: assignmentId };
  const draft = initial(intent, room);
  const goal = goals(slot)[0]!.goal;
  expect(readEdit(slot, draft).error).toBe("unchanged");
  expect(readEdit(slot, { ...draft, weight: "49,125" }).edit).toEqual({
    slotId: slot.slotId,
    goalId: goal.id,
    programRevision: slot.programRevision,
    weight: 49.125,
    repsMin: goal.repsMin,
    repsMax: goal.repsMax,
  });
  expect(readEdit(slot, { ...draft, weight: "49999.999" }).edit?.weight).toBe(
    49999.999,
  );
  expect(readEdit(slot, { ...draft, weight: "0" }).edit?.weight).toBe(0);
  for (const weight of ["", "-2", "1.0001", "50000", "1e2", "5,5.5"]) {
    expect(readEdit(slot, { ...draft, weight }).error).toBe("weight");
  }
  for (const [min, max] of [
    ["0", "1"],
    ["10", "9"],
    ["1", "1000"],
    ["5.5", "9"],
  ] as const) {
    expect(readEdit(slot, { ...draft, min, max }).error).toBe("reps");
  }
  expect(readEdit(slot, { ...draft, revision: 42 }).error).toBe(
    "staleProposal",
  );
  expect(readEdit(slot, { ...draft, slotId: id() }).error).toBe(
    "staleProposal",
  );
  expect(readEdit(slot, { ...draft, goalId: id() }).error).toBe(
    "staleProposal",
  );
  goal.weight = null;
  expect(selectedGoal(slot).weight).toBe("");
  expect(
    validate(intent, { ...draft, max: "999" }, snapshot).fields?.edit?.weight,
  ).toBeNull();
  room.proposals = [proposal];
  expect(validate(intent, { ...draft, max: "9" }, snapshot).error).toBe(
    "pending",
  );
});
test("approval and rejection are client decisions; stale proposals cannot be applied", () => {
  for (const asCoach of [true, false]) {
    const snapshot = sample(asCoach);
    const { proposal, room } = snapshot;
    room.proposals = [proposal];
    const approve = { action: "approve", id: proposal.id } as const;
    expect(validate(approve, blank, snapshot).error).toBe(
      asCoach ? "stale" : null,
    );
    proposal.stale = true;
    expect(validate(approve, blank, snapshot).error).toBeTruthy();
    expect(
      validate({ action: "reject", id: proposal.id }, blank, snapshot).error,
    ).toBe(asCoach ? "stale" : null);
    expect(
      validate({ action: "withdraw", id: proposal.id }, blank, snapshot).error,
    ).toBe(asCoach ? null : "stale");
    proposal.stale = false;
    room.upcoming = [];
    expect(validate(approve, blank, snapshot).error).toBeTruthy();
  }
});
test("lost acknowledgements and permission errors are distinct from invalid and stale submissions", () => {
  expect(failureOf(404, "not_found", "claim")).toBe("invalidCode");
  expect(failureOf(404)).toBe("missing");
  expect(failureOf(403)).toBe("access");
  expect(failureOf(409, "actor_changed")).toBe("access");
  expect(failureOf(409, "private_exercise")).toBe("personal");
  expect(failureOf(409, "already_assigned")).toBe("assigned");
  expect(failureOf(503, undefined, "approve")).toBe("unconfirmed");
  for (const code of [
    "stale_revision",
    "stale_program",
    "stale_proposal",
    "stale_workout",
    "pending_proposal",
    "active_invite",
    "operation_reused",
  ]) {
    expect(refreshNeeded(failureOf(409, code))).toBe(true);
  }
});
for (const locale of ["ru", "en"] as const)
  test(
    "program targets, client decisions and private thread visibility in " +
      locale,
    () => {
      const { profile, room, book, proposal, workoutId, link } = sample(
        false,
        locale,
      );
      const t = coachText[locale];
      room.proposals = [proposal];
      profile.timeZone = "Pacific/Honolulu";
      const render = () =>
        renderToStaticMarkup(
          createElement(Room, {
            profile,
            room: allowedRoom(room),
            begin: () => {},
            reload: () => {},
            focusWorkout: workoutId,
          }),
        );
      const detail = render();
      const date = civilDay("2026-12-09", locale);
      expect(date).toContain(locale === "ru" ? "9 дек" : "Dec 9");
      expect(detail).toContain(date);
      expect(detail).toContain("data-coach-approve");
      expect(detail).toContain("data-coach-upcoming");
      expect(detail).toContain("data-coach-diff");
      expect(detail).toContain(t.after);
      expect(detail).toContain(locale === "ru" ? "55 кг" : "55 lb");
      expect(detail).toContain("&lt;i&gt;example&lt;/i&gt;");
      expect(detail).not.toContain("<i>example</i>");
      expect(detail).not.toContain(profile.id);
      expect(detail).not.toContain(profile.email);
      proposal.stale = true;
      expect(render()).toContain(t.outdated);
      link.results = false;
      expect(render()).not.toContain("data-coach-stats");
      expect(render()).not.toContain("example");
      const list = renderToStaticMarkup(
        createElement(Book, {
          book,
          profile,
          side: "client",
          visit: () => {},
          setSide: () => {},
          begin: () => {},
          locked: false,
        }),
      );
      expect(list).not.toContain("data-coach-notice");
      expect(list).toContain(numberFor(link));
    },
  );
