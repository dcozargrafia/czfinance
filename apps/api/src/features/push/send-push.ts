import { buildPushPayload, type PushMessage } from '@block65/webcrypto-web-push'
import { eq, inArray } from 'drizzle-orm'
import type { Context } from 'hono'
import type { AppEnv } from '../../app-env'
import type { Db } from '../../db'
import type { Locale } from '../../shared/locale'
import { log } from '../../shared/log'
import type { McpContext } from '../../shared/mcp-context'
import { publicUrl } from '../../shared/public-url'
import { expiredPushStatus } from './expired-push-status'
import { pushConfigFrom, type PushConfig } from './push-config'
import { pushSubscription } from './push-subscription.schema'
import { pushCopy, type PushKind } from './push-copy'

export type WaitUntil = (task: Promise<void>) => void

/** Side-effect capability injected by adapters so use cases own notification decisions. */
export type PushEffects = {
  notify: (kind: PushKind) => Promise<void> | void
}

export function pushEffects(
  waitUntil: WaitUntil | undefined,
  db: Db,
  userId: string,
  locale: Locale,
  config: PushConfig | null,
): PushEffects {
  return {
    notify: (kind) => schedulePush(waitUntil, db, userId, locale, config, kind),
  }
}

export function httpPushEffects(c: Context<AppEnv>): PushEffects {
  return pushEffects(getWaitUntil(c), c.var.db, c.var.userId, c.var.locale, pushConfigFrom(c.env))
}

export function mcpPushEffects(ctx: McpContext): PushEffects {
  return pushEffects(ctx.waitUntil, ctx.db, ctx.userId, ctx.locale, ctx.push)
}

export function getWaitUntil(c: Pick<Context, 'executionCtx'>): WaitUntil | undefined {
  try {
    const ctx = c.executionCtx
    return ctx.waitUntil?.bind(ctx)
  } catch {
    // Hono throws when app.request() has no execution context.
    return undefined
  }
}

export function schedulePush(waitUntil: WaitUntil | undefined, ...args: Parameters<typeof sendPush>) {
  const task = sendPush(...args)
  // Without a Worker execution context, finish delivery inline.
  if (!waitUntil) return task
  waitUntil(task)
}

const PUSH_BATCH_SIZE = 5

/**
 * Delivers one notification to the subscriptions a caller already read, five at a time. It never
 * throws: the write already landed, so a failed push is logged and the remaining subscriptions are
 * still tried.
 */
export async function deliverPush(
  db: Db,
  userId: string,
  subscriptions: (typeof pushSubscription.$inferSelect)[],
  locale: Locale,
  config: PushConfig,
  kind: PushKind,
) {
  const message: PushMessage = {
    data: pushCopy(kind, locale),
    options: { ttl: 60, urgency: 'normal' },
  }
  // Collected and deleted together: the daily run budgets one delete per user, however many of
  // that user's devices answered gone.
  const gone: string[] = []
  const deliver = async (row: (typeof subscriptions)[number]) => {
    try {
      // Recheck stored endpoints before fetching them.
      if (!publicUrl(row.endpoint)) {
        log.error('push.invalid_endpoint', { userId, subscriptionId: row.id })
        return
      }
      const payload = await buildPushPayload(
        message,
        { endpoint: row.endpoint, expirationTime: null, keys: { p256dh: row.p256dh, auth: row.auth } },
        config,
      )
      const response = await fetch(row.endpoint, { ...payload, signal: AbortSignal.timeout(5_000) })
      if (expiredPushStatus(response.status)) {
        gone.push(row.id)
      } else if (!response.ok) {
        log.error('push.delivery_failed', { userId, subscriptionId: row.id, status: response.status })
      }
    } catch (error) {
      log.error('push.delivery_error', { userId, subscriptionId: row.id, error })
    }
  }
  for (let i = 0; i < subscriptions.length; i += PUSH_BATCH_SIZE) {
    await Promise.all(subscriptions.slice(i, i + PUSH_BATCH_SIZE).map(deliver))
  }
  if (gone.length === 0) return
  try {
    await db.delete(pushSubscription).where(inArray(pushSubscription.id, gone))
  } catch (error) {
    log.error('push.expired_delete_failed', { userId, error })
  }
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
  if (!config) return
  try {
    const subscriptions = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId))
    await deliverPush(db, userId, subscriptions, locale, config, kind)
  } catch (error) {
    log.error('push.notification_failed', { userId, error })
  }
}
