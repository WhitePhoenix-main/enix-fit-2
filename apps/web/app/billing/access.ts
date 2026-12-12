import type { Profile } from "@enix/api-client";

// Limit what an old profile can display. Only the API can authorize a protected action.
export function currentAccess(
  profile: Profile | null | undefined,
  now: number,
) {
  const grant = profile?.entitlements;
  if (!profile || !grant) return profile;
  const validTier = grant.trainer
    ? grant.tier === "trainer" && grant.pro
    : grant.tier === (grant.pro ? "pro" : "free");
  if (
    validTier &&
    (grant.expiresAt === null || Date.parse(grant.expiresAt) > now)
  )
    return profile;
  return { ...profile, entitlements: null };
}
