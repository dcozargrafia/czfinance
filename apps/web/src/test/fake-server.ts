/**
 * For tests that need the real clients (`shared/api.ts`, `authClient`): only `fetch` is replaced.
 * Import it before any app module: the auth client keeps the `fetch` it finds when it loads.
 */
type Answer = (init?: RequestInit) => Response | Promise<Response>;

let routes: Record<string, Answer[]> = {};
let asked: string[] = [];
let languages: (string | null)[] = [];

globalThis.fetch = async (input, init) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input, 'http://localhost:3000');
  asked.push(pathname);
  languages.push(new Headers(init?.headers).get('accept-language'));
  const answers = routes[pathname] ?? [json(null)];
  const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
  return answer(init);
};

/** Answers each path with its list, in order; the last answer stays. A path nobody named gets `null`. */
export function serve(answers: Record<string, Answer[]>) {
  routes = answers;
  asked = [];
  languages = [];
  // The paths asked for, in order: the caller's view of what went out.
  return asked;
}

/** The language each call of the last `serve` asked for, in order. */
export const languagesAsked = () => languages;

export const json =
  (body: unknown, status = 200): Answer =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** How the browser reports the 15 s limit of the auth client, in its own words. */
export const noAnswer: Answer = () =>
  Promise.reject(new DOMException('signal is aborted without reason', 'AbortError'));

/** A server that never answers: the call ends only when its own signal says so. */
export const untilCut: Answer = (init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
  });
