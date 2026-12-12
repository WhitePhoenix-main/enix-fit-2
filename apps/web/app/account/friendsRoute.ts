// The fragment is a pointer. Only an authenticated API request can grant access.
const path =
  /^friends(?:\/(new\/)?([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}))?$/i;
export function friendsRoute(hash: string) {
  const match = path.exec(hash);
  if (!match) return null;
  const id = match[2]?.toLowerCase() ?? null;
  return { focusId: match[1] ? null : id, programId: match[1] ? id : null };
}
export function programRoute(hash: string) {
  const match = /^plans\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.exec(
    hash,
  );
  return match?.[1]?.toLowerCase() ?? null;
}
