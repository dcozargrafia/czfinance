import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/http.ts';
import type { Locale } from '../../shared/locale.ts';
import { log } from '../../shared/log.ts';
import { emailSenderFrom, type EmailEnv, type EmailSender } from '../email/email-sender.ts';
import { inviteMessage } from '../email/invite-message.ts';
import { invite } from './admin.schema.ts';
import { generateInviteToken, hashInviteToken, inviteStatus, type InviteStatus } from './invite-rules.ts';

export type InviteEmailStatus = 'sent' | 'failed' | 'not_sent';

export type InviteSummary = {
  id: string;
  label: string | null;
  invitedEmail: string | null;
  status: InviteStatus;
  maxUses: number | null;
  usesCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export const createInviteInput = z
  .object({
    label: z.string().trim().max(120).optional(),
    maxUses: z.number().int().min(1).max(10_000).nullable().optional(),
    expiresInHours: z.number().int().min(1).max(8760).nullable().optional(),
    email: z.string().trim().email().max(254).optional(),
    restrictToEmail: z.boolean().optional(),
  })
  .refine((data) => !data.restrictToEmail || Boolean(data.email), {
    message: 'Email is required when restrictToEmail is true',
    path: ['email'],
  });

export type CreateInviteInput = z.infer<typeof createInviteInput>;

function toInviteSummary(row: typeof invite.$inferSelect, now: Date): InviteSummary {
  return {
    id: row.id,
    label: row.label,
    invitedEmail: row.invitedEmail,
    status: inviteStatus(row, now),
    maxUses: row.maxUses,
    usesCount: row.usesCount,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listInvites(db: Db): Promise<InviteSummary[]> {
  const now = new Date();
  const rows = await db.select().from(invite).orderBy(desc(invite.createdAt)).all();
  return rows.map((row) => toInviteSummary(row, now));
}

export async function createInvite(
  db: Db,
  createdBy: string,
  origin: string,
  input: CreateInviteInput,
  opts: { env?: EmailEnv; locale?: Locale; sender?: EmailSender | null } = {},
): Promise<{ invite: InviteSummary; token: string; url: string; emailStatus: InviteEmailStatus }> {
  const now = new Date();
  const id = crypto.randomUUID();
  const token = generateInviteToken();
  const tokenHash = await hashInviteToken(token);
  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;
  const invitedEmail = input.restrictToEmail && normalizedEmail ? normalizedEmail : null;
  const label = input.label && input.label.length > 0 ? input.label : normalizedEmail;
  // An email-restricted invite targets one person, so maxUses is fixed at 1.
  const maxUses = invitedEmail ? 1 : (input.maxUses ?? null);
  const expiresAt = input.expiresInHours != null ? new Date(now.getTime() + input.expiresInHours * 3600 * 1000) : null;

  const row: typeof invite.$inferSelect = {
    id,
    tokenHash,
    label,
    invitedEmail,
    maxUses,
    usesCount: 0,
    expiresAt,
    revokedAt: null,
    createdBy,
    createdAt: now,
  };

  await db.insert(invite).values(row);

  const url = `${origin}/sign-up?invite=${encodeURIComponent(token)}`;
  const sender = opts.sender !== undefined ? opts.sender : opts.env ? emailSenderFrom(opts.env) : null;
  let emailStatus: InviteEmailStatus = 'not_sent';

  if (normalizedEmail && sender) {
    const message = inviteMessage(opts.locale ?? 'en', url);
    try {
      await sender.send({
        to: normalizedEmail,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      emailStatus = 'sent';
    } catch (error) {
      // Keep the invite and return the link so the admin can still copy it manually.
      log.error('admin.invite_email_failed', { inviteId: id, error });
      emailStatus = 'failed';
    }
  }

  return {
    invite: toInviteSummary(row, now),
    token,
    url,
    emailStatus,
  };
}

export async function revokeInvite(db: Db, inviteId: string): Promise<{ id: string; revokedAt: string }> {
  const existing = await db.select().from(invite).where(eq(invite.id, inviteId)).get();
  if (!existing) throw new AppError('invite_not_found', 404);

  const revokedAt = existing.revokedAt ?? new Date();
  if (!existing.revokedAt) {
    await db.update(invite).set({ revokedAt }).where(eq(invite.id, inviteId));
  }

  return { id: existing.id, revokedAt: revokedAt.toISOString() };
}
