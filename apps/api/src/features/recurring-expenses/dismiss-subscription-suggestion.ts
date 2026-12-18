import { z } from 'zod'
import type { Db } from '../../db'
import { subscriptionDismissal } from './subscription-dismissal.schema'

export const dismissSubscriptionSuggestionInput = z.object({
  key: z.string().trim().min(1).max(300).describe('The suggestion key returned by the suggestions list'),
})

/** Remembers a dismissed suggestion for this user only, so it never comes back. */
export async function dismissSubscriptionSuggestion(
  db: Db,
  userId: string,
  input: z.infer<typeof dismissSubscriptionSuggestionInput>,
) {
  await db
    .insert(subscriptionDismissal)
    .values({ userId, suggestionKey: input.key })
    .onConflictDoNothing()
  return { key: input.key }
}
