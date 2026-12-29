/**
 * A stand-in for `#/shared/api` in component tests: the Hono client is a proxy that records each
 * call and answers from the handlers a test registered, so no Worker runs. `unwrap` mirrors the
 * real one closely enough to surface the API's `{ code, message }` failures as `ApiError`.
 */
type Reply = { ok: boolean; status: number; json(): Promise<unknown> };
type ApiNode = ((...args: unknown[]) => Promise<Reply>) & { readonly [key: string]: ApiNode };

/** A handler can answer only the calls it recognizes, so one path can answer two different requests. */
type When = (args: unknown[]) => boolean;

type Handler = { path: string; reply: Reply; when?: When };

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const asRead = () => ({});
export const withoutTimeLimit = {};
export const networkError = () => new ApiError('network', 'No connection', 0);

const handlers: Handler[] = [];
/** Every call the app made, in order: the test asserts on the path and the arguments. */
export const calls: { path: string; args: unknown[] }[] = [];

const empty: Reply = { ok: true, status: 200, json: async () => ({}) };

/** Answer a call whose path ends with `path` (for example `accounts.$get`) with `data`. */
export function respond(path: string, data: unknown, when?: When) {
  handlers.push({ path, when, reply: { ok: true, status: 200, json: async () => data } });
}

/** Answer a call whose path ends with `path` with an API failure. */
export function fail(path: string, status: number, code: string, message: string, when?: When) {
  handlers.push({ path, when, reply: { ok: false, status, json: async () => ({ code, message }) } });
}

export function resetApi() {
  handlers.length = 0;
  calls.length = 0;
}

function replyFor(path: string, args: unknown[]): Reply {
  for (let index = handlers.length - 1; index >= 0; index -= 1) {
    const handler = handlers[index];
    if (handler && path.endsWith(handler.path) && (handler.when?.(args) ?? true)) return handler.reply;
  }
  return empty;
}

function node(parts: string[]): ApiNode {
  const call = (...args: unknown[]) => {
    const path = parts.join('.');
    calls.push({ path, args });
    return Promise.resolve(replyFor(path, args));
  };
  return new Proxy(call, {
    get(_target, prop) {
      // A symbol (or `then`) is never a route: leave it alone so the proxy is not a thenable.
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return node([...parts, prop]);
    },
  }) as ApiNode;
}

export const api = node([]);

export async function unwrap(call: Promise<Reply>): Promise<unknown> {
  const response = await call;
  if (response.ok) return response.json();
  const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
  throw new ApiError(body?.code ?? 'internal', body?.message ?? 'Request failed', response.status);
}

export async function unwrapBlob(call: Promise<Reply>): Promise<Blob> {
  const response = await call;
  if (response.ok) return new Blob();
  const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
  throw new ApiError(body?.code ?? 'internal', body?.message ?? 'Request failed', response.status);
}
