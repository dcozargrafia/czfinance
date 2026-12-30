type McpUser = { isAnonymous?: boolean | null; banned?: boolean | null; banExpires?: Date | null };

/**
 * The rule that decides whose money an agent may reach.
 *
 * A guest explores the app, but it never hands its ledger to somebody else's software, and a banned
 * user is out of the agent as it is out of the web.
 * The rule is on its own, so it can be checked without a database.
 */
export function blocksMcp(row: McpUser | undefined, now = new Date()): boolean {
  // A user that no longer exists owns nothing, so the token is stale.
  if (!row) return true;
  return row.isAnonymous === true || isBanned(row, now);
}

/**
 * The same comparison Better Auth's admin plugin makes at sign-in. It clears `banned` only then, so
 * the flag alone would keep an agent out after the ban expired.
 */
function isBanned({ banned, banExpires }: McpUser, now: Date): boolean {
  const expired = banExpires != null && banExpires.getTime() < now.getTime();
  return banned === true && !expired;
}
