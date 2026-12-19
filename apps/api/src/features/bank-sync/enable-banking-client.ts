import { AppError } from '../../shared/errors';
import { log } from '../../shared/log';
import { importRs256Key } from './private-key';

const API_ORIGIN = 'https://api.enablebanking.com';
/** The token lives one hour; every call signs its own, so no cached token can outlive its key. */
const JWT_LIFETIME_SECONDS = 3600;
/** A provider that never answers must not hold the request open; one bound for every call. */
const REQUEST_TIMEOUT_MS = 15_000;

/** PSD2's baseline consent, for a bank that does not say how long it allows. */
export const DEFAULT_CONSENT_DAYS = 90;

/** The user's own application: the key is already unsealed when it reaches this client. */
export type EnableBankingCredentials = { appId: string; privateKey: string };

export type ProviderAspsp = {
  name: string;
  country: string;
  logo?: string | null;
  /** Consent length the bank allows, in seconds. */
  maximum_consent_validity?: number;
  /**
   * The PSU headers this bank declares in `GET /aspsps` (`required_psu_headers` there): it wants all
   * of them on every call a person is behind, and refuses one that carries none (422).
   */
  requiredPsuHeaders?: string[];
};

/** `GET /aspsps` as the provider sends it: `required_psu_headers` is the raw spelling of the field. */
type RawAspsp = Omit<ProviderAspsp, 'requiredPsuHeaders'> & { required_psu_headers?: string[] | null };

export type ProviderAccount = {
  uid: string;
  identification_hash?: string;
  name?: string | null;
  currency?: string;
  account_id?: { iban?: string | null } | null;
};

/** One movement of an account, as `GET /accounts/{uid}/transactions` returns it. */
export type ProviderTransaction = {
  /** The provider's stable movement id; the design's validation found it on every row. */
  entry_reference?: string | null;
  transaction_id?: string | null;
  /** `BOOK` is money that moved; `PDNG` is not booked yet. */
  status?: string | null;
  /** `CRDT` credits the account, `DBIT` debits it. */
  credit_debit_indicator?: string | null;
  transaction_amount?: { amount?: string; currency?: string } | null;
  booking_date?: string | null;
  remittance_information?: string | string[] | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
};

/** One page of movements: about 25 rows, and the key that asks for the next page. */
export type ProviderTransactionsPage = {
  transactions?: ProviderTransaction[];
  continuation_key?: string | null;
};

export type TransactionsQuery = { dateFrom: string; continuationKey?: string };

export type ProviderSession = {
  session_id: string;
  access?: { valid_until?: string };
  accounts?: ProviderAccount[];
};

export type StartAuthBody = {
  access: { valid_until: string };
  aspsp: { name: string; country: string };
  state: string;
  redirect_url: string;
  psu_type: 'personal';
};

/** The four Enable Banking calls this feature makes. A test injects its own `fetch`. */
export type BankProvider = {
  aspsps(country: string): Promise<ProviderAspsp[]>;
  /** Returns the URL the browser is sent to so the user can authorize at their bank. */
  startAuth(body: StartAuthBody): Promise<string>;
  createSession(code: string): Promise<ProviderSession>;
  /**
   * One page of movements. `psuHeaders` is what tells the bank a person is present; the cron sends
   * none, and a user-initiated fetch sends every header its request could build.
   */
  transactions(
    accountUid: string,
    query: TransactionsQuery,
    psuHeaders?: Record<string, string>,
  ): Promise<ProviderTransactionsPage>;
  revokeSession(sessionId: string): Promise<void>;
};

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/**
 * The RS256 token every call carries: header `{typ, alg, kid: appId}`, claims `iss`
 * `enablebanking.com`, `aud` `api.enablebanking.com`, and one hour of life.
 */
export async function signBankJwt({ appId, privateKey }: EnableBankingCredentials, now = new Date()): Promise<string> {
  const encoder = new TextEncoder();
  const iat = Math.floor(now.getTime() / 1000);
  const body = [
    base64url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }))),
    base64url(
      encoder.encode(
        JSON.stringify({
          iss: 'enablebanking.com',
          aud: 'api.enablebanking.com',
          iat,
          exp: iat + JWT_LIFETIME_SECONDS,
        }),
      ),
    ),
  ].join('.');
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    await importRs256Key(privateKey),
    encoder.encode(body),
  );
  return `${body}.${base64url(signature)}`;
}

/** The provider's own error name, the only part of a failed response that is safe to log. */
async function providerErrorName(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : undefined;
  } catch {
    return undefined;
  }
}

export function enableBanking(
  credentials: EnableBankingCredentials,
  fetchImpl: typeof fetch = globalThis.fetch,
): BankProvider {
  /**
   * One provider call. `route` is the template a failure event names: `path` can carry the session
   * id (on a revoke) and never reaches a log. `headers` is whatever the call adds to the token.
   */
  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    route = path,
    headers?: Record<string, string>,
  ): Promise<T | undefined> {
    const token = await signBankJwt(credentials);
    let response: Response;
    try {
      response = await fetchImpl(`${API_ORIGIN}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      // A timeout or a transport failure is the provider being unreachable: the same answer as an
      // error status, read by every caller as a provider failure.
      log.error('bank_sync.provider_error', { method, route });
      throw new AppError('bank_provider_error', 502);
    }
    if (!response.ok) {
      // The status and the error name only: a provider body can carry account data, and the token
      // and the key never reach a log.
      const name = await providerErrorName(response);
      log.error('bank_sync.provider_error', { status: response.status, name, method, route });
      // These two are refusals the user can act on, so they keep their own code and status instead
      // of the generic provider failure: a bank that wants PSU headers we could not build, and the
      // unattended quota of the day being spent.
      if (response.status === 422 && name === 'PSU_HEADER_NOT_PROVIDED') {
        throw new AppError('bank_psu_headers_required', 422);
      }
      if (response.status === 429 && name === 'ASPSP_RATE_LIMIT_EXCEEDED') {
        throw new AppError('bank_rate_limited', 429);
      }
      throw new AppError('bank_provider_error', 502);
    }
    if (response.status === 204) return undefined;
    try {
      return (await response.json()) as T;
    } catch {
      // Headers that arrive and a body that stalls or aborts after them are the same provider
      // failure as an unreachable one, seen later: every caller reads one 502, never a raw 500.
      log.error('bank_sync.provider_error', { status: response.status, method, route });
      throw new AppError('bank_provider_error', 502);
    }
  }

  return {
    async aspsps(country) {
      const answer = await call<{ aspsps?: RawAspsp[] }>(
        'GET',
        `/aspsps?country=${encodeURIComponent(country)}&service=AIS`,
      );
      return (answer?.aspsps ?? []).map(({ required_psu_headers: required, ...aspsp }) =>
        required ? { ...aspsp, requiredPsuHeaders: required } : aspsp,
      );
    },
    async startAuth(body) {
      const answer = await call<{ url?: string }>('POST', '/auth', body);
      if (typeof answer?.url !== 'string') throw new AppError('bank_provider_error', 502);
      return answer.url;
    },
    async createSession(code) {
      const answer = await call<ProviderSession>('POST', '/sessions', { code });
      if (typeof answer?.session_id !== 'string') throw new AppError('bank_provider_error', 502);
      return answer;
    },
    async transactions(accountUid, { dateFrom, continuationKey }, psuHeaders) {
      const params = new URLSearchParams({ date_from: dateFrom });
      if (continuationKey) params.set('continuation_key', continuationKey);
      // The account uid is a session handle, so a failure event names the template, not the path.
      const answer = await call<ProviderTransactionsPage>(
        'GET',
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${params}`,
        undefined,
        '/accounts/:id/transactions',
        psuHeaders,
      );
      return answer ?? {};
    },
    async revokeSession(sessionId) {
      await call('DELETE', `/sessions/${encodeURIComponent(sessionId)}`, undefined, '/sessions/:id');
    },
  };
}
