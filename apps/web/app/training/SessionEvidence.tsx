"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AccountError, getSession, type Profile } from "@enix/api-client";
import { libraryText, reportText } from "@enix/i18n";
import { Button, Notice, Sheet } from "@enix/ui";
import { SessionDetails } from "./History";
import { PlanStamp } from "../programs/Targets";

export type SessionSource = {
  sessionId: string;
  revision: number;
  setId?: string;
};
export function SessionEvidence({
  profile,
  source,
  close,
  refresh,
  recheck,
}: {
  profile: Profile;
  source: SessionSource;
  close: () => void;
  refresh: () => void;
  recheck: () => void;
}) {
  const { id, locale, theme } = profile;
  const t = reportText[locale];
  const query = useQuery({
    queryKey: ["workout-source", id, source.sessionId, source.revision],
    queryFn: () => getSession(id, source.sessionId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (
      query.error instanceof AccountError &&
      [401, 403, 409].includes(query.error.status)
    )
      recheck();
  }, [query.error, recheck]);
  const session = query.error ? undefined : query.data;
  const current =
    session?.status === "completed" &&
    session.revision === source.revision &&
    session.id === source.sessionId;
  useEffect(() => {
    if (!current || !source.setId) return;
    document
      .querySelector<HTMLElement>("[data-source-set]")
      ?.scrollIntoView({ block: "center" });
  }, [current, source]);
  return (
    <Sheet
      title={current ? session.data.title : t.source}
      theme={theme}
      locale={locale}
      label={libraryText[locale].close}
      onClose={close}
    >
      <div className="history-detail" data-analytics-evidence>
        {query.isLoading ? (
          <Notice kind="loading">{t.loading}</Notice>
        ) : query.error ? (
          <Notice kind="error">
            {t.failed}
            <Button onClick={() => void query.refetch()}>{t.retry}</Button>
          </Notice>
        ) : !current ? (
          <Notice kind="error">
            {t.changed}
            <Button data-source-refresh onClick={refresh}>
              {t.retry}
            </Button>
          </Notice>
        ) : (
          <>
            <p className="history-meta">
              <time dateTime={session.startedAt}>
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle:
                    session.importSource === "fitnotes" ? undefined : "short",
                  timeZone: session.timeZone,
                }).format(new Date(session.startedAt))}
              </time>{" "}
              · {session.timeZone}
            </p>
            <PlanStamp session={session} locale={locale} />
            <SessionDetails
              session={session}
              locale={locale}
              highlight={source.setId}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
