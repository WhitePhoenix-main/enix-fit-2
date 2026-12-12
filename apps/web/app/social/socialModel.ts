import type {
  ProgramView,
  SharePreview,
  SocialBook,
  SocialCommand,
  SocialContact,
  SocialShare,
} from "@enix/api-client";
import type { socialText } from "@enix/i18n";
export type Action = SocialCommand["action"];
export type Failure = keyof typeof socialText.ru.errors;
export type Intent =
  | { action: "visibility" | "invite" | "claim" }
  | { action: "cancelInvite"; id: string }
  | { action: "accept" | "decline" | "cancel" | "remove"; id: string }
  | { action: "share"; programId?: string }
  | { action: "import" | "revoke"; id: string };
export type Input = {
  code: string;
  alias: string;
  contactId: string;
  programId: string;
  consent: boolean;
};
export type Snapshot = { book: SocialBook; preview: SharePreview | null };
type Fields = Omit<SocialCommand, "operationId" | "baseRevision">;
type Validation =
  { fields: Fields; error: null } | { fields: null; error: Failure };

export function inviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function emptyInput(intent: Intent): Input {
  return {
    code: "",
    alias: "",
    contactId: "",
    programId: intent.action === "share" ? (intent.programId ?? "") : "",
    consent: false,
  };
}
export function validate(
  intent: Intent,
  input: Input,
  book: SocialBook,
  programs: ProgramView[],
): Validation {
  const { action } = intent;
  const base: Fields = {
    action,
    id: null,
    alias: null,
    code: null,
    showName: null,
    programId: null,
    version: null,
  };
  const fail = (error: Failure): Validation => ({ fields: null, error });
  const ok = (patch: Partial<Fields>): Validation => ({
    fields: { ...base, ...patch },
    error: null,
  });
  switch (action) {
    case "visibility":
      return ok({ showName: !book.showName });
    case "cancelInvite":
      return book.invite?.id === intent.id
        ? ok({ id: intent.id })
        : fail("stale");
    case "invite":
    case "claim": {
      const alias = input.alias.trim();
      if (!alias || alias.length > 36 || /\p{Cc}/u.test(input.alias))
        return fail("alias");
      if (action === "invite")
        return book.invite ? fail("active") : ok({ alias });
      const code = input.code.trim();
      if (!/^[a-f0-9]{64}$/.test(code)) return fail("code");
      return ok({ alias, code });
    }
    case "accept":
    case "decline":
    case "cancel":
    case "remove": {
      const expected =
        action === "remove"
          ? "friends"
          : action === "cancel"
            ? "outgoing"
            : "incoming";
      const contact = book.contacts.find((c) => c.id === intent.id);
      return contact?.status === expected
        ? ok({ id: intent.id })
        : fail("stale");
    }
    case "share": {
      const program = programs.find((p) => p.id === input.programId);
      if (!program) return fail("program");
      if (
        !book.contacts.some(
          (c) => c.status === "friends" && c.id === input.contactId,
        )
      )
        return fail("recipient");
      if (!input.consent) return fail("consent");
      return ok({
        id: input.contactId,
        programId: program.id,
        version: program.version,
      });
    }
    case "import":
    case "revoke": {
      const share = book.shares.find((s) => s.id === intent.id);
      if (!share || share.sent !== (action === "revoke") || share.copyId)
        return fail("stale");
      return ok({ id: share.id });
    }
  }
}
export function socialCommand(fields: Fields, book: SocialBook): SocialCommand {
  return {
    ...fields,
    operationId: crypto.randomUUID(),
    baseRevision: book.revision,
    code: fields.action === "invite" ? inviteCode() : fields.code,
  };
}

// A replay returns the latest book. Do not display an old secret for a newer invite.
export function issuedSecret(request: SocialCommand, book: SocialBook) {
  if (
    request.action !== "invite" ||
    !request.code ||
    !book.invite ||
    book.invite.alias !== request.alias ||
    book.revision !== request.baseRevision + 1
  )
    return null;
  return { code: request.code, inviteId: book.invite.id };
}
export function friendFor(book: SocialBook, share: SocialShare) {
  return book.contacts.find(
    (row) => row.status === "friends" && row.id === share.contactId,
  );
}
export function displayName(contact: SocialContact) {
  return contact.status === "friends" && contact.displayName
    ? contact.displayName
    : null;
}
export function connectionId(contact: SocialContact) {
  return contact.id.slice(0, 8);
}
export function authorizedPreview(
  owner: string,
  id: string,
  book: SocialBook,
  preview: SharePreview,
) {
  if (
    owner !== book.userId ||
    owner !== preview.userId ||
    preview.share.id !== id
  )
    return null;
  const share = book.shares.find((row) => row.id === id);
  if (
    !share ||
    share.contactId !== preview.share.contactId ||
    share.sent !== preview.share.sent ||
    share.version !== preview.share.version ||
    !friendFor(book, share)
  )
    return null;
  return { ...preview, share };
}
export function shareUrl(origin: string, id: string) {
  return new URL("/#friends/" + encodeURIComponent(id), origin).href;
}
export function failureOf(
  status: number,
  code?: string,
  action?: Action,
): Failure {
  if (status === 401 || status === 403 || code === "actor_changed")
    return "access";
  if (status === 404) return action === "claim" ? "invalidCode" : "missing";
  if (status === 409) {
    if (code === "private_exercise") return "personal";
    if (code === "stale_program") return "staleProgram";
    if (code === "already_shared") return "shared";
    if (code === "active_invite") return "active";
    return "stale";
  }
  if (status === 400 || status === 413) return "invalid";
  return status === 429 ? "busy" : action ? "unconfirmed" : "failed";
}
export const refreshNeeded = (failure: Failure | null) =>
  failure === "stale" ||
  failure === "staleProgram" ||
  failure === "missing" ||
  failure === "active";
