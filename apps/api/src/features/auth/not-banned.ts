import { eq, isNull, lt, or } from 'drizzle-orm';
import { user } from './auth.schema';

/**
 * The users the daily run works for: everyone but a banned one. A ban with an expiry ends by itself, as
 * at sign-in and at `/mcp` (`mcp/mcp-access-rule.ts`): Better Auth clears the flag only at the next sign-in.
 */
export const notBanned = (now: Date) => or(eq(user.banned, false), isNull(user.banned), lt(user.banExpires, now));
