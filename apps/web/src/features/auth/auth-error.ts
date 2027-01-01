import * as m from '@dqfinance/i18n/messages';

type AuthError = { status: number; code?: string; message?: string };

/**
 * What a form says when Better Auth refuses. The API's own refusals carry a code and a translated
 * message; the limit per IP answers 429 with no code and always in English.
 */
export function authErrorMessage({ status, code, message }: AuthError): string {
  if (status === 429 && !code) return m.error_rate_limited();
  return message ?? m.error_generic();
}
