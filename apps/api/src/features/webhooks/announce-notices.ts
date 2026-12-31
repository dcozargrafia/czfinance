import { isAnnounced } from './announcement-rule.ts';
import { deliverWebhook } from './deliver-webhook.ts';

/** How long one check may keep starting calls. A call already out ends by its own time limit. */
export const ANNOUNCE_TIME_LIMIT_MS = 20_000;

/** How many calls one check may make, whatever the number of due rows and however fast the hooks answer. */
export const ANNOUNCE_CALL_LIMIT = 100;

/** Workers let six connections wait for an answer at once: a seventh would spend its time limit in the queue. */
const PARALLEL_CALLS = 5;

type Hook = { id: string; url: string; secret: string };

/** One due date to announce, and what to do once every hook received it. */
export type Notice = {
  payload: { event: string };
  deliveryId: string;
  announced: () => void;
};

/**
 * Calls the hooks for each notice, inside the time and the calls one check may take. A hook that fails
 * is left out for the rest of the check. A notice is announced only when every hook received it, so one
 * cut halfway, or never started, is still owed: the next check sends it again with the same delivery id.
 *
 * `turn` moves with the day and picks the notice to start with, so every notice gets to be the first,
 * also while a hook keeps failing and nothing is marked.
 */
export async function announceNotices(hooks: Hook[], notices: Notice[], turn: number) {
  const deadline = Date.now() + ANNOUNCE_TIME_LIMIT_MS;
  const start = notices.length === 0 ? 0 : turn % notices.length;
  const failing = new Set<string>();
  const failures: string[] = [];
  let calls = 0;
  let delivered = 0;

  /** Calls the hooks still in use for one notice, and says how many received it. */
  const callHooks = async ({ payload, deliveryId }: Notice, live: Hook[]) => {
    let received = 0;
    for (let i = 0; i < live.length && Date.now() < deadline; i += PARALLEL_CALLS) {
      const group = live.slice(i, i + PARALLEL_CALLS);
      calls += group.length;
      const results = await Promise.all(group.map((hook) => deliverWebhook(hook, payload.event, payload, deliveryId)));
      results.forEach((result, index) => {
        const hook = group[index]!;
        if (result.delivered) {
          received++;
        } else {
          failing.add(hook.id);
          failures.push(`${hook.url}: ${result.error ?? 'the call failed'}`);
        }
      });
    }
    return received;
  };

  for (const notice of [...notices.slice(start), ...notices.slice(0, start)]) {
    const live = hooks.filter((hook) => !failing.has(hook.id));
    // A notice whose calls do not all fit waits whole: half of them would only repeat in the next check.
    if (live.length === 0 || calls + live.length > ANNOUNCE_CALL_LIMIT || Date.now() >= deadline) break;
    const received = await callHooks(notice, live);
    delivered += received;
    if (isAnnounced(received, hooks.length)) notice.announced();
  }
  return { delivered, failures };
}
