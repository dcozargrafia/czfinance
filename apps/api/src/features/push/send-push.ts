import { buildPushPayload, type PushMessage } from '@block65/webcrypto-web-push'
import { eq } from 'drizzle-orm'
import type { Context } from 'hono'
import type { Db } from '../../db'
import type { Locale } from '../../shared/locale'
import { publicUrl } from '../../shared/public-url'
import { expiredPushStatus } from './expired-push-status'
import type { PushConfig } from './push-config'
import { pushSubscription } from './push-subscription.schema'
import { pushCopy, type PushKind } from './push-copy'

export type WaitUntil = (task: Promise<void>) => void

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
 * One notification after a write that changes balances. It never throws: the write already landed, so a
 * failed push is logged and the remaining subscriptions are still tried.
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
    const message: PushMessage = {
      data: pushCopy(kind, locale),
      options: { ttl: 60, urgency: 'normal' },
    }
    const deliver = async (row: (typeof subscriptions)[number]) => {
      try {
        // Recheck stored endpoints before fetching them.
        if (!publicUrl(row.endpoint)) {
          console.error(`push subscription ${row.id} has an endpoint that is not a public https URL`)
          return
        }
        const payload = await buildPushPayload(
          message,
          { endpoint: row.endpoint, expirationTime: null, keys: { p256dh: row.p256dh, auth: row.auth } },
          config,
        )
        const response = await fetch(row.endpoint, { ...payload, signal: AbortSignal.timeout(5_000) })
        if (expiredPushStatus(response.status)) {
          await db.delete(pushSubscription).where(eq(pushSubscription.id, row.id))
        } else if (!response.ok) {
          console.error(`push send failed for subscription ${row.id}: ${response.status}`)
        }
      } catch (error) {
        console.error(`push send failed for subscription ${row.id}`, error)
      }
    }
    for (let i = 0; i < subscriptions.length; i += PUSH_BATCH_SIZE) {
      await Promise.all(subscriptions.slice(i, i + PUSH_BATCH_SIZE).map(deliver))
    }
  } catch (error) {
    console.error(`push notification failed for user ${userId}`, error)
  }
}
