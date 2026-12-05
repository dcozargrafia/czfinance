/** The one secret that opens registration; optional, so a deployment decides by setting it. */
export type InviteCodeEnv = {
  SIGNUP_INVITE_CODE?: string
}

/**
 * The configured invite code, trimmed, or null when registration is closed.
 * Unset and blank both close it: opening registration has to be an explicit act.
 */
export function inviteCodeFrom(env: InviteCodeEnv): string | null {
  const code = env.SIGNUP_INVITE_CODE?.trim() ?? ''
  return code === '' ? null : code
}

/**
 * Constant-time comparison: a wrong guess must not take measurably longer the more leading
 * characters it gets right, or the code could be found one character at a time.
 */
export function acceptsInviteCode(given: unknown, expected: string): boolean {
  const givenBytes = new TextEncoder().encode(typeof given === 'string' ? given.trim() : '')
  const expectedBytes = new TextEncoder().encode(expected)
  if (givenBytes.length !== expectedBytes.length) return false
  let difference = 0
  for (const [index, byte] of expectedBytes.entries()) difference |= givenBytes[index]! ^ byte
  return difference === 0
}
