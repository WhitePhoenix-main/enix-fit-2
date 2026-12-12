import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, expect } from "vitest";
import type {
  SharePreview,
  SocialBook,
  SocialContact,
  SocialShare,
} from "@enix/api-client";
import { socialText } from "@enix/i18n";
import { example } from "../fixtures/engine";
import { ContactList, SharedPlan } from "../../apps/web/app/social/Views";
import {
  authorizedPreview,
  connectionId,
  displayName,
  emptyInput,
  failureOf,
  inviteCode,
  issuedSecret,
  refreshNeeded,
  shareUrl,
  socialCommand,
  validate,
} from "../../apps/web/app/social/socialModel";

const id = () => crypto.randomUUID();
function scenario(locale: "ru" | "en" = "ru") {
  const { profile, program, library } = example(locale);
  const friend: SocialContact = {
    id: id(),
    alias: "North",
    myAlias: "East",
    displayName: "Visual name",
    status: "friends",
  };
  const share: SocialShare = {
    id: id(),
    contactId: friend.id,
    sent: false,
    name: program.plan.name,
    version: program.version,
    copyId: null,
  };
  const userId = profile.id;
  const book: SocialBook = {
    userId,
    revision: 8,
    showName: false,
    invite: null,
    contacts: [friend],
    shares: [share],
  };
  const preview: SharePreview = {
    userId,
    share,
    plan: program.plan,
    exercises: library.exercises.map((e) => ({
      exerciseId: e.id,
      ru: e.ru.name,
      en: e.en.name,
    })),
  };
  return { profile, book, friend, share, preview, userId, program };
}
const blank = emptyInput({ action: "invite" });
test("an invite secret is random, not visible in reads and never reissued from an advanced replay", () => {
  const { book } = scenario();
  expect(blank.alias).toBe("");
  const result = validate(
    { action: "invite" },
    { ...blank, alias: "  North  " },
    book,
    [],
  );
  expect(result.fields?.code).toBeNull();
  const cmd = socialCommand(result.fields!, book);
  expect(cmd.baseRevision).toBe(book.revision);
  expect(cmd.alias).toBe("North");
  expect(/^[a-f0-9]{64}$/.test(cmd.code!)).toBe(true);
  expect(cmd.code === inviteCode()).toBe(false);
  const invite = {
    id: id(),
    alias: "North",
    expiresAt: "2026-12-01T10:00:00Z",
  };
  const current = { ...book, invite, revision: book.revision + 1 };
  expect(issuedSecret(cmd, current)?.code === cmd.code).toBe(true);
  expect(issuedSecret(cmd, book)).toBeNull();
  expect(
    issuedSecret(cmd, { ...current, revision: current.revision + 1 }),
  ).toBeNull();
  expect(
    issuedSecret(cmd, { ...current, invite: { ...invite, alias: "South" } }),
  ).toBeNull();
  expect(
    validate({ action: "invite" }, { ...blank, alias: "North" }, current, [])
      .error,
  ).toBe("active");
  expect(
    validate({ action: "cancelInvite", id: invite.id }, blank, current, [])
      .fields?.id,
  ).toBe(invite.id);
  expect(
    validate({ action: "cancelInvite", id: id() }, blank, current, []).error,
  ).toBe("stale");
});
test("claim validates alias in UTF-16 and accepts only a complete lower case invite", () => {
  const { book } = scenario(),
    intent = { action: "claim" } as const;
  for (const alias of [" ", "", "One\u0000Two", "\rAlias", "🌙".repeat(19)])
    expect(validate(intent, { ...blank, alias }, book, []).error).toBe("alias");
  const alias = "🌙".repeat(18);
  for (const code of ["", "a".repeat(63), "A".repeat(64), "0".repeat(65)])
    expect(validate(intent, { ...blank, alias, code }, book, []).error).toBe(
      "code",
    );
  const code = inviteCode();
  const fields = validate(
    intent,
    { ...blank, alias, code: " " + code + " " },
    book,
    [],
  ).fields!;
  expect(fields.alias).toBe(alias);
  expect(socialCommand(fields, book).code === code).toBe(true);
});
test("relationship transitions follow the current status and reveal opted-in names after acceptance only", () => {
  const { book, friend } = scenario();
  for (const status of ["friends", "outgoing", "incoming"] as const) {
    const contact = { ...friend, status };
    expect(displayName(contact)).toBe(
      status === "friends" ? friend.displayName : null,
    );
    for (const action of ["cancel", "decline", "accept", "remove"] as const) {
      const valid =
        status === "friends"
          ? action === "remove"
          : status === "outgoing"
            ? action === "cancel"
            : action === "accept" || action === "decline";
      const result = validate(
        { action, id: contact.id },
        blank,
        { ...book, contacts: [contact] },
        [],
      );
      expect(result.error).toBe(valid ? null : "stale");
    }
  }
  expect(
    validate({ action: "visibility" }, blank, book, []).fields?.showName,
  ).toBe(true);
  expect(
    validate({ action: "visibility" }, blank, { ...book, showName: true }, [])
      .fields?.showName,
  ).toBe(false);
});
test("sharing pins the version, requires the chosen friend and explicit consent, and drops irrelevant inputs", () => {
  const { book, friend, program } = scenario();
  const intent = { action: "share", programId: program.id } as const;
  const initial = emptyInput(intent),
    input = {
      ...initial,
      contactId: friend.id,
      alias: "Hidden",
      code: "irrelevant",
    };
  expect(validate(intent, initial, book, []).error).toBe("program");
  expect(validate(intent, initial, book, [program]).error).toBe("recipient");
  expect(validate(intent, input, book, [program]).error).toBe("consent");
  expect(
    validate(
      intent,
      input,
      { ...book, contacts: [{ ...friend, status: "incoming" }] },
      [program],
    ).error,
  ).toBe("recipient");
  expect(
    validate(intent, { ...input, consent: true }, book, [program]).fields,
  ).toEqual({
    id: friend.id,
    programId: program.id,
    version: program.version,
    action: "share",
    showName: null,
    code: null,
    alias: null,
  });
});
test("a preview requires the correct actor, current version, direction and live relationship; the current copy id wins", () => {
  const { book, friend, share, userId, preview } = scenario();
  const ownerCheck = (b: SocialBook, p = preview) =>
    authorizedPreview(userId, share.id, b, p);
  expect(ownerCheck(book)).toEqual(preview);
  for (const bad of [
    { ...book, userId: id() },
    { ...book, shares: [] },
    { ...book, contacts: [] },
    { ...book, contacts: [{ ...friend, status: "incoming" as const }] },
  ])
    expect(ownerCheck(bad)).toBeNull();
  expect(ownerCheck(book, { ...preview, userId: id() })).toBeNull();
  for (const patch of [
    { id: id() },
    { contactId: id() },
    { sent: true },
    { version: share.version + 1 },
  ]) {
    expect(
      ownerCheck(book, { ...preview, share: { ...share, ...patch } }),
    ).toBeNull();
  }
  const copied = { ...share, copyId: id() },
    sent = { ...share, sent: true };
  expect(ownerCheck({ ...book, shares: [copied] })?.share).toEqual(copied);
  for (const row of [share, copied, sent]) {
    const current = { ...book, shares: [row] };
    expect(
      validate({ action: "import", id: row.id }, blank, current, []).error,
    ).toBe(row === share ? null : "stale");
    expect(
      validate({ action: "revoke", id: row.id }, blank, current, []).error,
    ).toBe(row === sent ? null : "stale");
  }
  expect(shareUrl("https://test.invalid/?private=1#data", share.id)).toBe(
    "https://test.invalid/#friends/" + share.id,
  );
});
test("server outcomes distinguish lost acknowledgements from denied and stale writes", () => {
  expect(failureOf(403)).toBe("access");
  expect(failureOf(401)).toBe("access");
  expect(failureOf(409, "actor_changed")).toBe("access");
  expect(failureOf(404, "not_found", "claim")).toBe("invalidCode");
  expect(failureOf(404)).toBe("missing");
  expect(failureOf(409, "private_exercise")).toBe("personal");
  expect(failureOf(409, "already_shared")).toBe("shared");
  expect(failureOf(503)).toBe("failed");
  expect(failureOf(503, undefined, "import")).toBe("unconfirmed");
  for (const code of [
    "active_invite",
    "operation_reused",
    "stale_program",
    "stale_revision",
  ])
    expect(refreshNeeded(failureOf(409, code))).toBe(true);
});
for (const locale of ["ru", "en"] as const)
  test("private contacts and frozen targets render in " + locale, () => {
    const { book, friend, profile, preview, share } = scenario(locale);
    const t = socialText[locale],
      begin = () => {};
    const pending: SocialContact = {
      ...friend,
      status: "incoming",
      id: id(),
      displayName: "Should stay hidden",
    };
    const list = renderToStaticMarkup(
      createElement(ContactList, {
        book: { ...book, contacts: [friend, pending] },
        profile,
        begin,
      }),
    );
    expect(list).toContain(connectionId(friend));
    expect(list).toContain(connectionId(pending));
    expect(list).toContain(t.verify);
    expect(list).not.toContain(pending.displayName!);
    expect(list).toContain(friend.displayName!);
    expect(list).not.toContain(profile.email);
    expect(list).not.toContain("data-social-copy-link");
    const render = (row: SocialShare) =>
      renderToStaticMarkup(
        createElement(SharedPlan, {
          book: { ...book, shares: [row] },
          profile,
          begin,
          preview: { ...preview, share: row },
        }),
      );
    const blockName = locale === "ru" ? "Блок 1" : "Block 1";
    preview.plan.blocks[0]!.name = blockName;
    const detail = render(share);
    expect(detail.split(blockName)).toHaveLength(2);
    expect(detail).toContain("data-social-import");
    expect(detail).toContain("RIR 2");
    expect(detail).toContain("RPE 8");
    expect(detail).not.toContain(profile.id);
    const copyId = id(),
      copy = render({ ...share, copyId });
    expect(copy).toContain("#plans/" + copyId);
    expect(copy).not.toContain(t.actions.import);
    const sender = render({ ...share, sent: true });
    expect(sender).toContain("data-social-copy-link");
    expect(sender).toContain("data-social-revoke");
    expect(sender).not.toContain("data-social-import");
  });
