import { and, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../db.ts';
import type { AuthAccessControl } from '../auth/auth.ts';
import { user } from '../auth/auth.schema.ts';
import type { AccessEnv } from '../auth/invite-code.ts';
import { getInstanceSettings } from './admin-settings.ts';
import { invite } from './admin.schema.ts';
import { hashInviteToken, inviteStatus } from './invite-rules.ts';

/** True when zero non-anonymous users exist in D1 (first real sign-up bootstraps super_admin). */
export async function checkNeedsSetup(db: Db): Promise<boolean> {
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(user)
    .where(sql`coalesce(${user.isAnonymous}, 0) = 0`)
    .get();
  return (row?.count ?? 0) === 0;
}

/** D1-backed implementation of AuthAccessControl, wired into createAuth at index.ts. */
export function createDbAuthAccess(db: Db, env: AccessEnv): AuthAccessControl {
  return {
    needsSetup: () => checkNeedsSetup(db),

    getInstancePolicy: async () => {
      const settings = await getInstanceSettings(db, env);
      return { registrationMode: settings.registrationMode, demoEnabled: settings.demoEnabled };
    },

    findValidInvite: async (rawToken: string, email?: string) => {
      const tokenHash = await hashInviteToken(rawToken);
      const row = await db.select().from(invite).where(eq(invite.tokenHash, tokenHash)).get();
      if (!row || inviteStatus(row) !== 'active') return null;
      if (row.invitedEmail !== null) {
        const normalized = email?.trim().toLowerCase() ?? '';
        if (normalized !== row.invitedEmail) return null;
      }
      return row.id;
    },

    consumeInvite: async (inviteId: string) => {
      const now = new Date();
      const updated = await db
        .update(invite)
        .set({ usesCount: sql`${invite.usesCount} + 1` })
        .where(
          and(
            eq(invite.id, inviteId),
            isNull(invite.revokedAt),
            or(isNull(invite.expiresAt), gt(invite.expiresAt, now)),
            or(isNull(invite.maxUses), lt(invite.usesCount, invite.maxUses)),
          ),
        )
        .returning({ id: invite.id })
        .get();
      return updated !== undefined;
    },

    releaseInvite: async (inviteId: string) => {
      // Undoes only a reservation this sign-up made: a stale release must not push the count below zero.
      await db
        .update(invite)
        .set({ usesCount: sql`${invite.usesCount} - 1` })
        .where(and(eq(invite.id, inviteId), gt(invite.usesCount, 0)));
    },

    promoteIfFirstSuperAdmin: async (userId: string) => {
      const promoted = await db
        .update(user)
        .set({ role: 'super_admin' })
        .where(
          and(
            eq(user.id, userId),
            sql`not exists (select 1 from user where role = 'super_admin' and coalesce(is_anonymous, 0) = 0)`,
          ),
        )
        .returning({ id: user.id })
        .get();
      return promoted !== undefined;
    },

    countOtherSuperAdmins: async (excludeUserId: string) => {
      const row = await db
        .select({ count: sql<number>`count(*)` })
        .from(user)
        .where(
          and(
            eq(user.role, 'super_admin'),
            ne(user.id, excludeUserId),
            sql`coalesce(${user.isAnonymous}, 0) = 0`,
            sql`coalesce(${user.banned}, 0) = 0`,
          ),
        )
        .get();
      return row?.count ?? 0;
    },
  };
}
