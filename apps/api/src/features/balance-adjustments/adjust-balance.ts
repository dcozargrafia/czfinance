import { z } from 'zod';
import type { Db } from '../../db';
import { isoDateTime } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { currencyCode, fromCents, toCents } from '../../shared/money';
import { resolveSource, sourceColumns, sourceRef } from '../accounts/source';
import { computeBalancesAt, currentBalanceOf } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { assertCurrencyEnabled } from '../settings/get-settings';
import type { PushEffects } from '../push/send-push';
import { claimAdjustment } from './adjustment-claim';

export const adjustBalanceInput = z.object({
  source: sourceRef.describe('A product, cash wallet or credit card'),
  observedBalance: z
    .number()
    .max(1e12)
    .multipleOf(0.01)
    .describe(
      'Real balance at `adjustedAt`, now by default (decimal, not cents); for a credit card the debt owed in `currency` (positive)',
    ),
  currency: currencyCode.optional().describe("Credit cards only: which debt currency (defaults to the card's)"),
  // The balance the user saw. When the balance moved since, the adjustment is refused: two of them
  // must not both apply the same difference.
  expectedBalance: z
    .number()
    .max(1e12)
    .multipleOf(0.01)
    .optional()
    .describe('The balance the user saw (decimal, not cents); the adjustment is refused when it moved'),
  note: z.string().trim().max(200).optional(),
  // A balance is observed, so its instant has passed. A future one would reset the balance on that
  // date and swallow every movement recorded until then.
  adjustedAt: isoDateTime
    .refine((value) => new Date(value).getTime() <= Date.now(), { message: 'Must not be in the future' })
    .optional()
    .describe('When the balance was observed (ISO 8601 datetime, not in the future); defaults to now'),
});

/** Sets the real balance by recording the difference; movements stay untouched (design D2). */
export async function adjustBalance(
  db: Db,
  userId: string,
  input: z.infer<typeof adjustBalanceInput>,
  effects?: PushEffects,
) {
  const source = await resolveSource(db, userId, input.source);
  // A debit card has no balance of its own: adjust its product instead.
  if (source.cardKind === 'debit') throw new AppError('credit_card_required');
  const currency = source.cardKind === 'credit' ? (input.currency ?? source.currency) : source.currency;
  // The source's own currency is enabled already; a debt currency the caller names must be too.
  if (currency !== source.currency) await assertCurrencyEnabled(db, userId, currency);

  // One instant for the whole call. The write refuses a correction that read the same balance; the
  // balance compared and the one returned stop here, like the screen's, so a movement dated later is
  // in neither; and the adjustment is dated here by default, so the returned balance includes it.
  const readAt = new Date();
  const ledger = await getLedger(db, userId);
  const balanceAt = (at: Date) => currentBalanceOf(computeBalancesAt({ ...ledger, at }), source.ref, currency);
  const now = balanceAt(readAt);
  // The balance the user saw is the one the adjustment was made against. When it has moved, the
  // difference would be wrong, so the adjustment waits for the user to see the new balance.
  if (input.expectedBalance !== undefined && toCents(input.expectedBalance) !== now) {
    throw new AppError('balance_changed', 409);
  }
  // The observed balance belongs to the adjustment's own instant (design D2), so a backdated one is
  // compared with the balance at that date; the movements after it still count on top.
  const adjustedAt = input.adjustedAt ? new Date(input.adjustedAt) : readAt;
  const current = input.adjustedAt ? balanceAt(adjustedAt) : now;
  const observed = toCents(input.observedBalance);
  const delta = observed - current;
  if (delta === 0) return { delta: 0, balance: fromCents(now) };

  const result = await db.run(
    claimAdjustment(
      {
        id: crypto.randomUUID(),
        userId,
        ref: source.ref,
        currency,
        observedCents: observed,
        deltaCents: delta,
        note: input.note || null,
        adjustedAt: adjustedAt.getTime(),
        createdAt: Date.now(),
      },
      readAt.getTime(),
    ),
  );
  // The row is written only when nothing adjusted this balance after the read, so two tabs that
  // sent the same correction write one row, not two.
  if ((result.meta.changes ?? 0) === 0) throw new AppError('balance_changed', 409);
  ledger.adjustments.push({
    ...sourceColumns(source.ref),
    currency,
    observedBalanceCents: observed,
    deltaCents: delta,
    adjustedAt,
  });
  const balance = balanceAt(readAt);
  // A zero delta already returned early above, so only real adjustments are announced.
  await effects?.notify('balance_adjustment');
  return { delta: fromCents(delta), balance: fromCents(balance) };
}
