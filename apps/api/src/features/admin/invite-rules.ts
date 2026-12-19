export const REGISTRATION_MODES = ['open', 'invite_only', 'closed'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export type InviteStatus = 'active' | 'used_up' | 'expired' | 'revoked';

export type InviteStateFields = {
  maxUses: number | null;
  usesCount: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

/** Derives the canonical lifecycle status of an invite at `now`. */
export function inviteStatus(inv: InviteStateFields, now = new Date()): InviteStatus {
  if (inv.revokedAt !== null) return 'revoked';
  if (inv.expiresAt !== null && inv.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (inv.maxUses !== null && inv.usesCount >= inv.maxUses) return 'used_up';
  return 'active';
}

export function isRegistrationMode(value: unknown): value is RegistrationMode {
  return typeof value === 'string' && (REGISTRATION_MODES as readonly string[]).includes(value);
}

/** Default registration mode when no instance_settings row exists yet. */
export function defaultRegistrationMode(hasEnvInviteCode: boolean): RegistrationMode {
  return hasEnvInviteCode ? 'invite_only' : 'open';
}

/** Generates a 256-bit URL-safe random invite token (shown once to the admin). */
export function generateInviteToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** SHA-256 hex digest of a trimmed invite token; only the hash is stored in D1. */
export async function hashInviteToken(rawToken: string): Promise<string> {
  const data = new TextEncoder().encode(rawToken.trim());
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
