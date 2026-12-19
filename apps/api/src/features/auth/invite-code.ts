/** Optional env secrets for static invite fallback and existing-deployment super_admin promotion. */
export type AccessEnv = {
  SIGNUP_INVITE_CODE?: string;
  SUPER_ADMIN_EMAIL?: string;
};

/**
 * The configured static invite code, trimmed, or null when unset/blank.
 * Kept from issue #33 so deployments using a Worker secret keep working alongside DB invites.
 */
export function inviteCodeFrom(env: AccessEnv): string | null {
  const code = env.SIGNUP_INVITE_CODE?.trim() ?? '';
  return code === '' ? null : code;
}

/** Normalized SUPER_ADMIN_EMAIL, or null when unset/blank. */
export function superAdminEmailFrom(env: AccessEnv): string | null {
  const email = env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  return email === '' ? null : email;
}

/**
 * Constant-time comparison: a wrong guess must not take measurably longer the more leading
 * characters it gets right, or the code could be found one character at a time.
 */
export function acceptsInviteCode(given: unknown, expected: string): boolean {
  const givenBytes = new TextEncoder().encode(typeof given === 'string' ? given.trim() : '');
  const expectedBytes = new TextEncoder().encode(expected);
  if (givenBytes.length !== expectedBytes.length) return false;
  let difference = 0;
  for (const [index, byte] of expectedBytes.entries()) difference |= givenBytes[index]! ^ byte;
  return difference === 0;
}
