// The fragment is a pointer. Only an authenticated API request can grant access.
const path =
  /^friends(?:\/(new\/)?([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}))?$/i;
export function friendsRoute(hash: string) {
  const match = path.exec(hash);
  if (!match) return null;
  const id = match[2]?.toLowerCase() ?? null;
  return { focusId: match[1] ? null : id, programId: match[1] ? id : null };
}
const program =
  /^plans\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})(\/engine)?$/i;
export function programRoute(hash: string) {
  return program.exec(hash)?.[1]?.toLowerCase() ?? null;
}
export function engineRoute(hash: string) {
  const match = program.exec(hash);
  return match?.[2] ? match[1]!.toLowerCase() : null;
}
export function gymRoute(hash: string) {
  return (
    /^library\/gym\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i
      .exec(hash)?.[1]
      ?.toLowerCase() ?? null
  );
}
