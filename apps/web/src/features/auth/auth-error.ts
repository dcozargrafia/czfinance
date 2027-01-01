import * as m from '@dqfinance/i18n/messages';
import { MIN_PASSWORD_LENGTH } from './password-rule.ts';

type AuthError = { status: number; code?: string; message?: string };

/**
 * The refusals the API writes itself, already in the language of the request. Better Auth's own always
 * come in English, so a message is shown only when its code is here; `auth-error.test.ts` compares this
 * list with the code of the API.
 */
export const TRANSLATED_BY_API: ReadonlySet<string> = new Set([
  'CANNOT_MODIFY_SELF',
  'DEMO_DISABLED',
  'LAST_SUPER_ADMIN',
  'PASSWORD_COMPROMISED',
  'PASSWORD_CONFIRMATION_MISMATCH',
  'PASSWORD_CONFIRMATION_MISSING',
  'REGISTRATION_CLOSED',
  'SIGNUP_INVITE_CODE_INVALID',
  'TOO_MANY_FAILED_SIGN_INS',
]);

/** The refusals worded here: Better Auth's that a person can meet, and the API's with no language of its own. */
export const WORDED_HERE: ReadonlyMap<string, () => string> = new Map([
  ['BANNED_USER', () => m.auth_banned()],
  // Only a guest has an account with no password.
  ['CREDENTIAL_ACCOUNT_NOT_FOUND', () => m.error_guest_not_allowed()],
  ['GUEST_MCP_DENIED', () => m.guest_mcp_denied()],
  ['INVALID_EMAIL', () => m.auth_invalid_email()],
  // The same for a wrong password and for an email with no account: the form must not tell them apart.
  ['INVALID_EMAIL_OR_PASSWORD', () => m.auth_invalid_credentials()],
  ['INVALID_PASSWORD', () => m.error_wrong_password()],
  ['INVALID_TOKEN', () => m.auth_reset_password_invalid()],
  ['PASSWORD_TOO_LONG', () => m.auth_password_too_long()],
  // Better Auth has this code too, with no number in its message.
  ['PASSWORD_TOO_SHORT', () => m.auth_password_too_short({ min: MIN_PASSWORD_LENGTH })],
  ['UNAUTHORIZED', () => m.error_unauthorized()],
  ['USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', () => m.auth_email_taken()],
  ['USER_NOT_FOUND', () => m.auth_user_not_found()],
  ['YOU_ARE_NOT_ALLOWED_TO_BAN_USERS', () => m.auth_not_admin()],
  ['YOU_ARE_NOT_ALLOWED_TO_CHANGE_USERS_ROLE', () => m.auth_not_admin()],
]);

/** Better Auth's refusals with no code: the limit per IP, and a session that ended. */
const WORDED_BY_STATUS: ReadonlyMap<number, () => string> = new Map([
  [401, () => m.error_unauthorized()],
  [429, () => m.error_rate_limited()],
]);

/** What a screen says when a call through `authClient` is refused, always in the language of the app. */
export function authErrorMessage({ status, code, message }: AuthError): string {
  const translated = code && TRANSLATED_BY_API.has(code) ? message : undefined;
  const worded = code ? WORDED_HERE.get(code) : WORDED_BY_STATUS.get(status);
  return translated ?? worded?.() ?? m.error_generic();
}
