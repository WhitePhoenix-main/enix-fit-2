import { test, expect } from "vitest";
import { AccountError, isFeatureRequired } from "@enix/api-client";
import { currentAccess } from "../../apps/web/app/billing/access";
import { preset, rangeState } from "../../apps/web/app/analytics/ranges";
import { example } from "../fixtures/engine";
import { billingText } from "../../packages/i18n/billing";

test("local expiry removes gated controls at the boundary without touching the offline profile", () => {
  const { profile } = example();
  const expiresAt = "2030-01-03T08:12:34Z";
  const now = Date.parse(expiresAt);
  const local = {
    ...profile,
    entitlements: { ...profile.entitlements!, expiresAt },
  };
  expect(currentAccess(local, now - 1)).toBe(local);
  expect(currentAccess(local, now)).toEqual({ ...local, entitlements: null });
  expect(local.entitlements.trainer).toBe(true);
  for (const grant of [
    { ...local.entitlements, expiresAt: "invalid" },
    { ...local.entitlements, pro: false },
  ]) {
    expect(
      currentAccess({ ...profile, entitlements: grant }, now - 1)?.entitlements,
    ).toBeNull();
  }
  expect(currentAccess(null, now)).toBeNull();
});
test("a feature denial is separate from authentication errors", () => {
  expect(isFeatureRequired(new AccountError(403, "feature_required"))).toBe(
    true,
  );
  for (const error of [
    new AccountError(401),
    new AccountError(403),
    new AccountError(409, "actor_changed"),
  ])
    expect(isFeatureRequired(error)).toBe(false);
});
test("single period filters ignore hidden fields and reject invalid dates", () => {
  const value = { ...preset("2026-02-01", 28), compareFrom: "" };
  expect(rangeState(value, false)).toEqual({
    valid: true,
    overlap: false,
    different: false,
  });
  expect(rangeState(value).valid).toBe(false);
  expect(rangeState({ ...value, to: "2026-02-30" }, false).valid).toBe(false);
});
test("subscription comparison covers all rows in both locales", () => {
  for (const t of Object.values(billingText)) {
    expect(new Set(t.rows).size).toBe(11);
    expect(t.rows.every((row) => row.trim())).toBe(true);
  }
});
