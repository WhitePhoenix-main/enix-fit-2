import type { CoachBook, CoachLink, Profile } from "@enix/api-client";
import { coachText, type Locale } from "@enix/i18n";
import { Button, Panel } from "@enix/ui";
import { Bell, UserPlus, UsersRound } from "lucide-react";
import {
  hasSetDetails,
  numberFor,
  scopedBook,
  type Side,
  type Begin,
} from "./coachModel";
export function stamp(value: string, profile: Profile) {
  return new Date(value).toLocaleString(profile.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: profile.timeZone,
  });
}
export function Scopes({ link, locale }: { link: CoachLink; locale: Locale }) {
  const t = coachText[locale];
  const details = hasSetDetails(link);
  return (
    <div className="cw-scopes">
      <span data-enabled={link.results}>
        {t.results} · {link.results ? t.on : t.off}
      </span>
      <span data-enabled={link.results && link.feedback}>
        {t.feedback} · {link.results && link.feedback ? t.on : t.off}
      </span>
      {link.status === "active" && (
        <span data-coach-set-details-state data-enabled={details}>
          {t.setDetails} · {details ? t.on : t.off}
        </span>
      )}
    </div>
  );
}
export function Identity({
  link,
  locale,
}: {
  link: CoachLink;
  locale: Locale;
}) {
  const t = coachText[locale];
  return (
    <div className="cw-notes">
      {link.alias && (
        <strong>
          <bdi>{link.alias}</bdi>
        </strong>
      )}
      <p className="cw-sub">
        {t.alias} · <bdi>{link.myAlias}</bdi>
      </p>
      <p className="cw-sub">
        {t.number} · <code>{numberFor(link)}</code>
      </p>
    </div>
  );
}

type Props = {
  profile: Profile;
  book: CoachBook;
  side: Side;
  setSide: (side: Side) => void;
  visit: (link: CoachLink) => void;
  begin: Begin;
  locked: boolean;
};
export function Book({
  book: raw,
  profile,
  side,
  setSide,
  visit,
  begin,
  locked,
}: Props) {
  const { locale } = profile,
    t = coachText[locale];
  const trainer = side === "trainer";
  const allowed = profile.entitlements?.trainer === true;
  const restricted = trainer && !allowed;
  const book = scopedBook(raw, allowed);
  const { invite } = book;
  const links = book.links.filter((l) => l.asCoach === trainer);
  const notices = book.notices.flatMap((n) => {
    const link = book.links.find((l) => l.id === n.linkId);
    return link && (n.kind !== "comment" || (link.results && link.feedback))
      ? [{ n, link }]
      : [];
  });
  const unread = notices.filter(({ n }) => !n.seen).length;
  return (
    <div className="cw-stack" data-coach-book>
      <div className="cw-segment" role="group" aria-label={t.role}>
        {(["trainer", "client"] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            data-coach-side={mode}
            disabled={locked}
            aria-pressed={mode === side}
            onClick={() => setSide(mode)}
          >
            {t[mode]}
          </button>
        ))}
      </div>
      <div className="cw-columns">
        <div className="cw-stack">
          <Panel className="cw-stack">
            <h2>
              <UserPlus size={19} />
              {restricted
                ? t.trainerAccess
                : trainer
                  ? t.inviteTitle
                  : t.applyTitle}
            </h2>
            {restricted && (
              <>
                <p>{t.trainerLimit}</p>
                <a data-tier-trainer href="#subscription" className="cw-link">
                  {t.subscription} · Trainer
                </a>
              </>
            )}
            {trainer && invite ? (
              <div className="cw-notes" data-coach-active>
                <strong>
                  {t.active}{" "}
                  <time dateTime={invite.expiresAt}>
                    {stamp(invite.expiresAt, profile)}
                  </time>
                </strong>
                <p className="cw-sub">
                  {t.alias} · <bdi>{invite.alias}</bdi>
                </p>
                <p className="cw-sub">{t.hiddenCode}</p>
              </div>
            ) : (
              !restricted && (
                <p className="cw-sub">
                  {trainer ? t.inviteIntro : t.applyIntro}
                </p>
              )
            )}
            {(!restricted || invite) && (
              <div className="cw-actions">
                {trainer ? (
                  invite ? (
                    <Button
                      disabled={locked}
                      variant="outline"
                      data-coach-cancel-invite
                      onClick={() =>
                        begin({ action: "cancelInvite", id: invite.id })
                      }
                    >
                      {t.actions.cancelInvite}
                    </Button>
                  ) : (
                    <Button
                      disabled={locked}
                      data-coach-invite
                      onClick={() => begin({ action: "invite" })}
                    >
                      {t.actions.invite}
                    </Button>
                  )
                ) : (
                  <Button
                    disabled={locked}
                    data-coach-claim
                    onClick={() => begin({ action: "claim" })}
                  >
                    {t.enter}
                  </Button>
                )}
              </div>
            )}
          </Panel>
          {(!restricted || links.length > 0) && (
            <Panel className="cw-stack">
              <h2>
                <UsersRound size={20} />
                {trainer ? t.clients : t.coaches}
                <span className="cw-badge">{links.length}</span>
              </h2>
              {restricted && <p className="cw-sub">{t.restrictedLinks}</p>}
              {!links.length && (
                <p className="cw-sub" data-coach-empty>
                  {trainer ? t.emptyTrainer : t.emptyClient}
                </p>
              )}
              {links.map((link) => {
                const { id, status } = link;
                return (
                  <div
                    key={id}
                    className="cw-row cw-stack"
                    data-coach-link={id}
                    data-status={status}
                  >
                    <div className="cw-notes">
                      <span className="cw-accent">
                        {status === "active"
                          ? t.activeLink
                          : trainer
                            ? t.request
                            : t.waiting}
                      </span>
                      <Identity {...{ link, locale }} />
                    </div>
                    {!restricted && <Scopes {...{ link, locale }} />}
                    <div className="cw-actions">
                      {restricted && status === "active" ? (
                        <Button
                          disabled={locked}
                          data-coach-revoke
                          variant="outline"
                          onClick={() => begin({ action: "revoke", id })}
                        >
                          {t.actions.revoke}
                        </Button>
                      ) : status === "active" ? (
                        <Button
                          disabled={locked}
                          variant="outline"
                          data-coach-open
                          onClick={() => visit(link)}
                        >
                          {t.open}
                        </Button>
                      ) : trainer ? (
                        <>
                          {!restricted && (
                            <Button
                              disabled={locked}
                              data-coach-accept
                              onClick={() => begin({ action: "accept", id })}
                            >
                              {t.actions.accept}
                            </Button>
                          )}
                          <Button
                            disabled={locked}
                            variant="outline"
                            data-coach-decline
                            onClick={() => begin({ action: "decline", id })}
                          >
                            {t.actions.decline}
                          </Button>
                        </>
                      ) : (
                        <Button
                          disabled={locked}
                          variant="outline"
                          data-coach-withdraw-request
                          onClick={() => begin({ action: "cancel", id })}
                        >
                          {t.actions.cancel}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </Panel>
          )}
        </div>
        <Panel className="cw-stack">
          <h2>
            <Bell size={19} />
            {t.inbox}
            {unread > 0 && (
              <span className="cw-badge" aria-label={t.new + " " + unread}>
                {unread}
              </span>
            )}
          </h2>
          {!notices.length ? (
            <p className="cw-sub">{t.inboxEmpty}</p>
          ) : (
            notices.map(({ n, link }) => (
              <div
                key={n.id}
                data-coach-notice={n.id}
                className="cw-row cw-stack"
              >
                <div className="cw-notes">
                  <span className={n.seen ? "cw-sub" : "cw-accent"}>
                    {n.seen ? t.read : t.new} · {stamp(n.at, profile)}
                  </span>
                  <strong>{t.notices[n.kind]}</strong>
                  <p className="cw-sub">
                    {link.asCoach ? t.asClient : t.asCoach} ·{" "}
                    <bdi>{link.alias}</bdi> · <code>{numberFor(link)}</code>
                  </p>
                </div>
                <div className="cw-actions">
                  {link.status === "active" && (
                    <Button
                      disabled={locked}
                      data-coach-visit
                      variant="outline"
                      onClick={() => visit(link)}
                    >
                      {t.visit}
                    </Button>
                  )}
                  {!n.seen && (
                    <Button
                      disabled={locked}
                      data-coach-seen
                      variant="quiet"
                      onClick={() => begin({ action: "seen", id: n.id })}
                    >
                      {t.seen}
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </Panel>
      </div>
      <p className="cw-sub">
        {t.privacy} {t.limits}
      </p>
    </div>
  );
}
