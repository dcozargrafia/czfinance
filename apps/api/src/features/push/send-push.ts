import { buildPushPayload, type PushMessage } from '@block65/webcrypto-web-push';
import { eq, inArray } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppEnv } from '../../app-env';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { log } from '../../shared/log';
import type { McpContext } from '../../shared/mcp-context';
import { publicUrl } from '../../shared/public-url';
import { expiredPushStatus } from './expired-push-status';
import { pushConfigFrom, type PushConfig } from './push-config';
import { pushSubscription } from './push-subscription.schema';
import { claimBudgetAlerts } from '../budgets/budget-alerts';
import { pushCopy, type PushContent, type PushKind } from './push-copy';

export type WaitUntil = (task: Promise<void>) => void;

/** Side-effect capability injected by adapters so use cases own notification decisions. */
export type PushEffects = {
  notify: (kind: PushKind) => Promise<void> | void;
  /** After expenses in these categories were written: alerts the budgets they pushed past 80% or 100%. */
  checkBudgets: (categoryIds: string[]) => Promise<void> | void;
};

export function pushEffects(
  waitUntil: WaitUntil | undefined,
  db: Db,
  userId: string,
  locale: Locale,
  config: PushConfig | null,
): PushEffects {
  return {
    notify: (kind) => schedulePush(waitUntil, db, userId, locale, config, kind),
    checkBudgets: (categoryIds) => {
      const task = alertBudgets(db, userId, locale, config, categoryIds);
      if (!waitUntil) return task;
      waitUntil(task);
    },
  };
}

export function httpPushEffects(c: Context<AppEnv>): PushEffects {
  return pushEffects(getWaitUntil(c), c.var.db, c.var.userId, c.var.locale, pushConfigFrom(c.env));
}

export function mcpPushEffects(ctx: McpContext): PushEffects {
  return pushEffects(ctx.waitUntil, ctx.db, ctx.userId, ctx.locale, ctx.push);
}

export function getWaitUntil(c: Pick<Context, 'executionCtx'>): WaitUntil | undefined {
  try {
    const ctx = c.executionCtx;
    return ctx.waitUntil?.bind(ctx);
  } catch {
    // Hono throws when app.request() has no execution context.
    return undefined;
  }
}

export function schedulePush(waitUntil: WaitUntil | undefined, ...args: Parameters<typeof sendPush>) {
  const task = sendPush(...args);
  // Without a Worker execution context, finish delivery inline.
  if (!waitUntil) return task;
  waitUntil(task);
}

const PUSH_BATCH_SIZE = 5;

/** How long one delivery may keep starting messages. A call already out ends by its own time limit. */
export const PUSH_TIME_LIMIT_MS = 20_000;

/** What one delivery did, counted per device and kind: the daily run's summary reads it (#108). */
export type PushOutcome = {
  /** The deliveries the push service accepted. */
  sent: number;
  /** The ones it refused, or that never reached it. */
  failed: number;
  /** The ones whose device answered gone, and was removed. */
  gone: number;
};

/** `deliverPushes` for a caller that needs only the counts. */
export async function deliverPush(...args: Parameters<typeof deliverPushes>): Promise<PushOutcome> {
  return (await deliverPushes(...args)).outcome;
}

/**
 * Delivers one notification, or one notification per kind, to the subscriptions a caller already
 * read, five at a time. It never throws: the write already landed, so a failed push is logged and
 * the remaining subscriptions are still tried. It returns what each delivery did, as counts only.
 *
 * The messages go out in order until `PUSH_TIME_LIMIT_MS`, and `attempted` says how many of them did:
 * the rest never left. A device that gives no answer is left out of the messages after that one.
 */
export async function deliverPushes(
  db: Db,
  userId: string,
  subscriptions: (typeof pushSubscription.$inferSelect)[],
  locale: Locale,
  config: PushConfig,
  kind: PushContent | PushContent[],
): Promise<{ outcome: PushOutcome; attempted: number }> {
  const deadline = Date.now() + PUSH_TIME_LIMIT_MS;
  const kinds = Array.isArray(kind) ? kind : [kind];
  const outcome: PushOutcome = { sent: 0, failed: 0, gone: 0 };
  // Collected across every kind and deleted together: the daily run budgets one delete per user,
  // however many kinds it sends and however many devices answered gone.
  const gone = new Set<string>();
  const silent = new Set<string>();
  let attempted = 0;
  for (const current of kinds) {
    const live = subscriptions.filter((row) => !gone.has(row.id) && !silent.has(row.id));
    if (live.length === 0 || Date.now() >= deadline) break;
    attempted += 1;
    const message: PushMessage = {
      data: pushCopy(current, locale),
      options: { ttl: 60, urgency: 'normal' },
    };
    const deliver = async (row: (typeof subscriptions)[number]) => {
      try {
        // Recheck stored endpoints before fetching them.
        if (!publicUrl(row.endpoint)) {
          outcome.failed += 1;
          log.error('push.invalid_endpoint', { userId, subscriptionId: row.id });
          return;
        }
        const payload = await buildPushPayload(
          message,
          { endpoint: row.endpoint, expirationTime: null, keys: { p256dh: row.p256dh, auth: row.auth } },
          config,
        );
        // No redirect: the check above saw this URL only, so a followed hop would evade it.
        const response = await fetch(row.endpoint, {
          ...payload,
          redirect: 'manual',
          signal: AbortSignal.timeout(5_000),
        });
        if (expiredPushStatus(response.status)) {
          outcome.gone += 1;
          gone.add(row.id);
        } else if (!response.ok) {
          outcome.failed += 1;
          log.error('push.delivery_failed', { userId, subscriptionId: row.id, status: response.status });
        } else {
          outcome.sent += 1;
        }
      } catch (error) {
        outcome.failed += 1;
        silent.add(row.id);
        log.error('push.delivery_error', { userId, subscriptionId: row.id, error });
      }
    };
    for (let i = 0; i < live.length; i += PUSH_BATCH_SIZE) {
      await Promise.all(live.slice(i, i + PUSH_BATCH_SIZE).map(deliver));
    }
  }
  if (attempted < kinds.length) log.info('push.messages_left', { userId, left: kinds.length - attempted });
  if (gone.size === 0) return { outcome, attempted };
  try {
    await db.delete(pushSubscription).where(inArray(pushSubscription.id, [...gone]));
  } catch (error) {
    log.error('push.expired_delete_failed', { userId, error });
  }
  return { outcome, attempted };
}

/**
 * One notification after a write that changes balances, to every subscription of the user.
 */
export async function sendPush(
  db: Db,
  userId: string,
  locale: Locale,
  config: PushConfig | null,
  kind: PushKind = 'expense',
) {
  if (!config) return;
  try {
    const subscriptions = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
    await deliverPush(db, userId, subscriptions, locale, config, kind);
  } catch (error) {
    log.error('push.notification_failed', { userId, error });
  }
}

/**
 * Pushes the budget thresholds these categories just crossed (#57). The devices are read before
 * anything is claimed, so a user without one keeps the month open. Like `sendPush`, it never throws.
 */
export async function alertBudgets(
  db: Db,
  userId: string,
  locale: Locale,
  config: PushConfig | null,
  categoryIds: string[],
) {
  if (!config || categoryIds.length === 0) return;
  try {
    let subscriptions: (typeof pushSubscription.$inferSelect)[] = [];
    const alerts = await claimBudgetAlerts(db, userId, locale, categoryIds, async () => {
      subscriptions = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
      return subscriptions.length > 0;
    });
    if (alerts.length) await deliverPush(db, userId, subscriptions, locale, config, alerts);
  } catch (error) {
    log.error('push.budget_alert_failed', { userId, error });
  }
}
