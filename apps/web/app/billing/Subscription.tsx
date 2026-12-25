import { useEffect, useState } from "react";
import { ArrowLeft, Check, Minus, RefreshCw, ShieldCheck } from "lucide-react";
import { billingText } from "@enix/i18n";
import { Button, Notice, Panel } from "@enix/ui";
import type { AccountState } from "../account/session";
import "./billing.css";
import { WeekComparison } from "./WeekComparison";

const tiers = ["Free", "Pro", "Trainer"] as const;
const required = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2] as const;

export function Subscription({
  state,
  fromReport = false,
}: {
  state: AccountState;
  fromReport?: boolean;
}) {
  const { profile, refreshFailed, retry, refreshProfile } = state;
  const [verified, setVerified] = useState(false);
  useEffect(() => {
    if (state.offline) {
      setVerified(false);
      return;
    }
    let active = true;
    void refreshProfile().then(() => {
      if (active) setVerified(true);
    });
    return () => {
      active = false;
    };
  }, [state.offline, refreshProfile]);
  const checking = !verified || state.checking;
  const { locale, timeZone, entitlements: access } = profile!;
  const t = billingText[locale];
  const offline = state.offline || state.localOnly;
  const expiry = access?.expiresAt;
  const level = access?.trainer ? 2 : access?.pro ? 1 : 0;
  const current =
    offline || refreshFailed || !access || checking ? null : level;
  const until =
    expiry && Number.isFinite(Date.parse(expiry))
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "long",
          timeStyle: "long",
          timeZone,
        }).format(new Date(expiry))
      : null;
  return (
    <div className="billing" data-subscription>
      <a
        className="billing-back"
        data-report-return={fromReport ? "" : undefined}
        href={fromReport ? "#progress" : "#profile"}
      >
        <ArrowLeft size={17} />
        {fromReport ? t.backToReport : t.back}
      </a>
      <header className="account-title">
        <h1 tabIndex={-1}>{t.title}</h1>
        <Button
          variant="outline"
          aria-label={t.refresh}
          data-refresh-tier
          disabled={offline || checking}
          onClick={retry}
        >
          <RefreshCw size={17} />
        </Button>
      </header>
      <div className="billing-grid">
        <div className="billing-status">
          {fromReport && <WeekComparison locale={locale} />}
          <div aria-live="polite">
            {offline ? (
              <Notice kind="offline">{t.offline}</Notice>
            ) : checking ? (
              <Notice kind="loading">{t.loading}</Notice>
            ) : current === null ? (
              <Notice kind="error">{t.failed}</Notice>
            ) : (
              <Panel
                className="billing-current"
                data-current-tier={access?.tier}
              >
                <div>
                  <ShieldCheck size={18} />
                  {t.current}
                </div>
                <h2>{tiers[current]}</h2>
                <p>{[t.basic, t.pro, t.trainer][current]}</p>
                {until && expiry && (
                  <p className="billing-expiry">
                    {t.activeUntil} <time dateTime={expiry}>{until}</time>
                  </p>
                )}
              </Panel>
            )}
          </div>
          <p>{t.details}</p>
          <p>{t.test}</p>
        </div>
        <Panel className="billing-table">
          <h2 id="billing-plans">{t.heading}</h2>
          <table aria-labelledby="billing-plans">
            <thead>
              <tr>
                <th scope="col">{t.features}</th>
                {tiers.map((name, i) => (
                  <th key={name} scope="col" data-selected={current === i}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((label, row) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {tiers.map((name, i) => {
                    const included = i >= required[row]!;
                    return (
                      <td key={name} data-selected={current === i}>
                        {included ? (
                          <Check size={18} aria-hidden />
                        ) : (
                          <Minus size={16} aria-hidden />
                        )}
                        <span className="sr-only">
                          {included ? t.yes : t.no}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}
