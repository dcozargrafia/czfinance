import type { AppType } from '@dqfinance/api/app-type';
import { hc } from 'hono/client';
import { currentLocale, m } from './i18n';

/** A read with no answer fails after this long, as the session check does (`auth-client.ts`). */
export const READ_TIMEOUT_MS = 15_000;

/** For a read sent as a POST, because its input does not fit in a URL: a preview that writes nothing. */
export const asRead = () => ({ init: { signal: AbortSignal.timeout(READ_TIMEOUT_MS) } });

/** For a read that may rightly take longer: a file to download. */
export const withoutTimeLimit = { init: { signal: null } };

/**
 * Only reads have a time limit. A write cut in the browser may have been saved anyway, and trying it
 * again would record it twice.
 */
const fetchWithReadLimit: typeof fetch = (input, init) =>
  init?.method === 'GET' && init.signal === undefined
    ? fetch(input, { ...init, ...asRead().init })
    : fetch(input, init);

/**
 * One client for the whole app: cookies for the session, and the locale for translated responses.
 * The API shares this origin, and every call runs in the browser (`ssr: false`), so paths stay relative.
 */
export const api = hc<AppType>('/', {
  fetch: fetchWithReadLimit,
  init: { credentials: 'include' },
  headers: () => ({ 'accept-language': currentLocale() }),
});

/** A failure the API reported. `code` is stable for logic; `message` is already translated. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type JsonResponse<T> = { ok: boolean; status: number; json(): Promise<T> };
type BlobResponse = { ok: boolean; status: number; blob(): Promise<Blob> };

/**
 * The API's `{ code, message }` failure. One with no message of its own (a crash, a proxy) is
 * `unexplained`: a form shows this generic text, and a section its own (`load-failure.ts`).
 */
async function apiFailure(response: { status: number; json?(): Promise<unknown> }) {
  const body = await response.json?.().catch(() => null);
  const { code, message } = (body ?? {}) as { code?: string; message?: string };
  return new ApiError(
    message ? (code ?? 'internal') : 'unexplained',
    message ?? m.error_generic(undefined, { locale: currentLocale() }),
    response.status,
  );
}

/** The server could not be reached, or did not answer in time (`timeout`): the browser's own text stays out. */
export const networkError = (cause?: unknown) =>
  new ApiError(
    // The auth client ends its own wait with an AbortError; `AbortSignal.timeout`, with a TimeoutError.
    cause instanceof Error && ['TimeoutError', 'AbortError'].includes(cause.name) ? 'timeout' : 'network',
    m.error_network(undefined, { locale: currentLocale() }),
    0,
  );

/** The body of a good answer, read inside the `try`: the connection can also break, or time out, halfway. */
async function answer<R extends { ok: boolean; status: number }, T>(
  call: Promise<R>,
  read: (response: R) => Promise<T>,
) {
  let response: R;
  try {
    response = await call;
    if (response.ok) return await read(response);
  } catch (cause) {
    throw networkError(cause);
  }
  throw await apiFailure(response);
}

/**
 * Awaits an API call and returns its body, turning failures into ApiError with the API's
 * translated message. Network failures (API down, timeout) become a reachability message.
 */
export const unwrap = <T>(call: Promise<JsonResponse<T>>): Promise<T> => answer(call, (response) => response.json());

/** The file body of a download (`GET /api/documents/:id`), with the same failures as `unwrap`. */
export const unwrapBlob = (call: Promise<BlobResponse>): Promise<Blob> => answer(call, (response) => response.blob());
