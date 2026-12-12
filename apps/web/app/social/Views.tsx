import { useState } from "react";
import {
  LockKeyhole,
  Copy,
  ArrowUpRight,
  UsersRound,
  UserPlus,
  BookOpen,
} from "lucide-react";
import type {
  SocialBook,
  Profile,
  SharePreview,
  SocialShare,
} from "@enix/api-client";
import {
  builderText,
  scheduleText,
  socialText,
  libraryText,
  type Locale,
} from "@enix/i18n";
import { Button, Field, Panel } from "@enix/ui";
import { message, goalRows, duration } from "../planner/plannerModel";
import {
  shareUrl,
  friendFor,
  displayName,
  connectionId,
  type Intent,
} from "./socialModel";

type Props = {
  profile: Profile;
  book: SocialBook;
  begin: (intent: Intent) => void;
};
function Access({
  share,
  lang,
  begin,
  detail = false,
}: {
  share: SocialShare;
  lang: Locale;
  begin: Props["begin"];
  detail?: boolean;
}) {
  const { id, sent, copyId } = share,
    t = socialText[lang];
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(
    null,
  );
  async function copy() {
    const url = shareUrl(window.location.origin, id);
    try {
      await navigator.clipboard.writeText(url);
      setLink({ url, copied: true });
    } catch {
      setLink({ url, copied: false });
    }
  }
  return (
    <>
      <div className="so-actions">
        {!detail && (
          <a data-social-open className="so-link" href={"#friends/" + id}>
            {t.open}
            <ArrowUpRight size={17} />
          </a>
        )}
        {sent ? (
          <>
            <Button variant="outline" data-social-copy-link={id} onClick={copy}>
              <Copy size={16} />
              {t.copyLink}
            </Button>
            <Button
              variant="quiet"
              data-social-revoke
              onClick={() => begin({ action: "revoke", id })}
            >
              {t.actions.revoke}
            </Button>
          </>
        ) : (
          detail &&
          (copyId ? (
            <a
              className="so-link"
              data-social-imported={copyId}
              href={"#plans/" + copyId}
            >
              {t.copyReady}
              <ArrowUpRight size={17} />
            </a>
          ) : (
            <Button
              data-social-import
              onClick={() => begin({ action: "import", id })}
            >
              {t.actions.import}
            </Button>
          ))
        )}
      </div>
      {link && sent && (
        <div className="so-stack so-form">
          <Field
            readOnly
            autoComplete="off"
            data-social-link={id}
            label={t.link}
            value={link.url}
            onClick={(event) => event.currentTarget.select()}
            onFocus={(event) => event.currentTarget.select()}
          />
          <p role="status" className="so-meta">
            {link.copied ? t.copied : t.manualCopy} · {t.linkNote}
          </p>
        </div>
      )}
    </>
  );
}

export function ContactList({ profile, book, begin }: Props) {
  const { locale: lang, timeZone } = profile,
    t = socialText[lang],
    s = scheduleText[lang];
  const { contacts, invite, shares, showName } = book;
  const friends = contacts.filter((c) => c.status === "friends");
  const requests = contacts.filter((c) => c.status !== "friends");
  function contactRows(rows: typeof contacts) {
    return rows.map((row) => {
      const { status, id } = row;
      return (
        <div
          key={id}
          data-social-contact={id}
          data-status={status}
          className="so-row so-between"
        >
          <div className="so-details">
            {status !== "friends" && (
              <span className="so-kicker">{t[status]}</span>
            )}
            <h3>
              <bdi>{row.alias}</bdi>
            </h3>
            {displayName(row) && (
              <p className="so-meta">
                {t.name} · <bdi>{displayName(row)}</bdi>
              </p>
            )}
            <p className="so-meta">
              {t.myAlias} · <bdi>{row.myAlias}</bdi>
            </p>
            <p className="so-meta">
              {t.connection} · <code>{connectionId(row)}</code>
            </p>
          </div>
          <div className="so-actions">
            {status === "incoming" ? (
              <>
                <Button
                  data-social-accept
                  onClick={() => begin({ action: "accept", id })}
                >
                  {t.actions.accept}
                </Button>
                <Button
                  variant="outline"
                  data-social-decline
                  onClick={() => begin({ action: "decline", id })}
                >
                  {t.actions.decline}
                </Button>
              </>
            ) : status === "outgoing" ? (
              <Button
                variant="outline"
                data-social-withdraw
                onClick={() => begin({ action: "cancel", id })}
              >
                {t.actions.cancel}
              </Button>
            ) : (
              <Button
                variant="quiet"
                data-social-remove
                onClick={() => begin({ action: "remove", id })}
              >
                {t.actions.remove}
              </Button>
            )}
          </div>
        </div>
      );
    });
  }
  return (
    <div data-social-book className="so-stack">
      <div className="so-grid">
        <Panel className="so-stack">
          <h2>
            <UserPlus size={19} />
            {t.inviteTitle}
          </h2>
          {invite ? (
            <div data-social-active className="so-details">
              <strong>
                {t.active}{" "}
                <time dateTime={invite.expiresAt}>
                  {new Date(invite.expiresAt).toLocaleString(lang, {
                    timeZone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
              </strong>
              <p className="so-meta">
                {t.myAlias} · <bdi>{invite.alias}</bdi>
              </p>
              <p className="so-meta">{t.hiddenCode}</p>
            </div>
          ) : (
            <p className="so-meta">{t.inviteLead}</p>
          )}
          <div className="so-actions">
            {invite ? (
              <Button
                variant="outline"
                data-social-cancel-invite
                onClick={() => begin({ action: "cancelInvite", id: invite.id })}
              >
                {t.cancelInvite}
              </Button>
            ) : (
              <Button
                data-social-invite
                onClick={() => begin({ action: "invite" })}
              >
                {t.create}
              </Button>
            )}
            <Button
              variant="outline"
              data-social-claim
              onClick={() => begin({ action: "claim" })}
            >
              {t.claim}
            </Button>
          </div>
        </Panel>
        <Panel className="so-stack">
          <h2>
            <LockKeyhole size={18} />
            {t.visibility}
          </h2>
          <p className="so-meta">{t.privacyNote}</p>
          <div className="so-between">
            <strong>{showName ? t.visible : t.hidden}</strong>
            <Button
              variant="outline"
              data-social-visibility
              aria-pressed={showName}
              onClick={() => begin({ action: "visibility" })}
            >
              {showName ? t.hide : t.show}
            </Button>
          </div>
        </Panel>
      </div>
      {!!requests.length && (
        <Panel className="so-stack">
          <h2>
            <UsersRound size={20} />
            {t.requests}
            <span className="so-count">{requests.length}</span>
          </h2>
          <p className="so-meta">{t.verify}</p>
          {contactRows(requests)}
        </Panel>
      )}
      <Panel className="so-stack">
        <div className="so-between">
          <h2>
            <UsersRound size={20} />
            {friends.length ? t.contacts : t.empty}
            {!!friends.length && (
              <span className="so-count">{friends.length}</span>
            )}
          </h2>
          {!!friends.length && (
            <Button
              data-social-share
              onClick={() => begin({ action: "share" })}
            >
              {t.share}
            </Button>
          )}
        </div>
        {friends.length ? (
          contactRows(friends)
        ) : (
          <p data-social-empty className="so-meta">
            {t.emptyNote}
          </p>
        )}
      </Panel>
      {!!friends.length && (
        <Panel className="so-stack">
          <h2>
            <BookOpen size={19} />
            {t.links}
          </h2>
          {!shares.length ? (
            <p className="so-meta">{t.emptyLinks}</p>
          ) : (
            shares.map((share) => {
              const friend = friendFor(book, share);
              if (!friend) return null;
              return (
                <div
                  key={share.id}
                  className="so-row so-stack"
                  data-social-share-row={share.id}
                  data-sent={String(share.sent)}
                >
                  <div className="so-details">
                    <span className="so-kicker">
                      {share.sent ? t.sent : t.received} ·{" "}
                      <bdi>{friend.alias}</bdi> ·{" "}
                      <code>{connectionId(friend)}</code>
                    </span>
                    <h3>
                      <bdi>{share.name}</bdi> · {s.version} {share.version}
                    </h3>
                    {share.copyId && <p className="so-meta">{t.savedCopy}</p>}
                  </div>
                  <Access {...{ share, lang, begin }} />
                </div>
              );
            })
          )}
        </Panel>
      )}
    </div>
  );
}

export function SharedPlan({
  profile,
  book,
  preview,
  begin,
}: Props & { preview: SharePreview }) {
  const { locale: lang } = profile,
    t = socialText[lang],
    s = scheduleText[lang];
  const { plan, share, exercises } = preview,
    friend = friendFor(book, share);
  if (!friend) return null;
  const names = new Map(exercises.map((row) => [row.exerciseId, row[lang]]));
  return (
    <div className="so-stack" data-social-preview>
      <Panel className="so-stack">
        <div className="so-details">
          <span className="so-kicker">
            {share.sent ? t.sent : t.received} · <bdi>{friend.alias}</bdi> ·{" "}
            <code>{connectionId(friend)}</code>
          </span>
          <h2>
            <bdi>{plan.name}</bdi>
          </h2>
          <strong>
            {s.version} {share.version} · {s[plan.mode]} · {s[plan.unit]}
          </strong>
          <p className="so-meta">
            {t.previewNote} {plan.startOn} · {plan.timeZone}
          </p>
        </div>
        <p className="so-meta">{t.independent}</p>
        <Access {...{ share, lang, begin }} detail />
      </Panel>
      {plan.blocks.map((block, bi) => (
        <Panel key={block.id} className="so-stack">
          <div className="so-details">
            {block.name.trim() !== s.block + " " + (bi + 1) && (
              <span className="so-kicker">
                {s.block} {bi + 1}
              </span>
            )}
            <h2>
              <bdi>{block.name}</bdi>
            </h2>
            {!!block.priorities.length && (
              <p className="so-meta">
                {t.priorities} ·{" "}
                {block.priorities
                  .map((key) => message(libraryText[lang].muscles, key))
                  .join(", ")}
              </p>
            )}
          </div>
          <div className="so-weeks">
            {block.weeks.map((week, index) => (
              <span key={index}>
                {s.week} {index + 1} · {week.weightDeltaPct > 0 ? "+" : ""}
                {week.weightDeltaPct}%{week.deload && " · " + s.deload}
              </span>
            ))}
          </div>
          {block.days.map((day, index) => (
            <div key={day.id} className="so-row so-stack">
              <h3>
                {day.weekday
                  ? builderText[lang].weekdays[day.weekday - 1]
                  : s.day + " " + (index + 1)}{" "}
                · <bdi>{day.name}</bdi>
              </h3>
              {day.items.map((item) => (
                <div key={item.id} className="so-details so-goal">
                  <strong>{names.get(item.exerciseId) ?? s.unknown}</strong>
                  {item.alternativeId && (
                    <p className="so-meta">
                      {s.alternate} ·{" "}
                      {names.get(item.alternativeId) ?? s.unknown}
                    </p>
                  )}
                  <p className="so-meta">
                    {s.progression} ·{" "}
                    {message(s.strategy, item.strategy, s.strategy.custom)} ·{" "}
                    {s.rest} {duration(item.restSeconds, lang)}
                    {item.group > 0 && " · " + s.group + " " + item.group}
                  </p>
                  {goalRows(item.sets, lang, plan.unit).map((row, idx) => (
                    <p key={idx}>
                      {row.count} × {row.title}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </Panel>
      ))}
    </div>
  );
}
