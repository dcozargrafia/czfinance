import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { fromCents, toCents } from '../../shared/money';
import { assertSourceOpen, openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceRefOf, type SourceRef } from '../accounts/source';
import { computeBalancesAt, currentBalanceOf, type Ledger } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { openingAdjustments } from '../balances/openings';
import { balanceAdjustment } from './balance-adjustment.schema';

// Signed: an account can be overdrawn, and a card can have credit in favour.
const signedAmount = z.number().min(-1e12).max(1e12).multipleOf(0.01);

export const previewOpeningInput = z.object({ observedBalance: signedAmount });

export const correctOpeningInput = z.object({
  observedBalance: signedAmount,
  /** What the screen announced for today: the correction is refused when it would no longer be that. */
  announced: z.object({ balance: signedAmount, cardTotal: signedAmount.nullable() }),
});

/**
 * Today's figures of one balance. A card also has its total: correcting a debt in another currency can
 * change its average cost, and so the total in the card's currency, even when the debt itself stays.
 */
function todayOf(ledger: Ledger, ref: SourceRef, currency: string, at: Date) {
  const balances = computeBalancesAt({ ...ledger, at });
  const card = balances.creditCards.find(({ ref: owner }) => ref.type === 'card' && owner.id === ref.id);
  return {
    balance: fromCents(currentBalanceOf(balances, ref, currency)),
    cardTotal: card ? fromCents(card.totalCents) : null,
  };
}

/** What a correction would leave, for the preview and the write alike. It writes nothing. */
async function planCorrection(db: Db, userId: string, id: string, observedBalance: number) {
  const ledger = await getLedger(db, userId);
  const opening = ledger.adjustments.find((adjustment) => adjustment.id === id);
  if (!opening) throw new AppError('adjustment_not_found', 404);
  if (!openingAdjustments(ledger).has(opening)) throw new AppError('adjustment_not_opening', 409);
  const ref = sourceRefOf(opening);
  const source = await resolveSource(db, userId, ref);
  assertSourceOpen(source);

  const observedBalanceCents = toCents(observedBalance);
  const corrected: Ledger = {
    ...ledger,
    adjustments: ledger.adjustments.map((row) => (row === opening ? { ...row, observedBalanceCents } : row)),
  };
  const now = new Date();
  return {
    opening,
    ref,
    observedBalanceCents,
    /** How many corrections this balance had when it was read: one more may pin today's balance. */
    adjustmentsSeen: ledger.adjustments.filter(
      (row) =>
        row.productId === opening.productId &&
        row.cashWalletId === opening.cashWalletId &&
        row.cardId === opening.cardId &&
        row.currency === opening.currency,
    ).length,
    view: {
      currency: opening.currency,
      cardCurrency: source.cardKind ? source.currency : null,
      current: todayOf(ledger, ref, opening.currency, now),
      corrected: todayOf(corrected, ref, opening.currency, now),
    },
  };
}

/** Today's figures before and after the correction, for the screen to announce. */
export const previewOpening = async (db: Db, userId: string, id: string, observedBalance: number) =>
  (await planCorrection(db, userId, id, observedBalance)).view;

/**
 * Corrects the balance first observed on a source (design D2). Only that row changes: the past works
 * back from it, and a later adjustment keeps the balance the user saw then, so today's stays.
 */
export async function correctOpening(
  db: Db,
  userId: string,
  id: string,
  { observedBalance, announced }: z.infer<typeof correctOpeningInput>,
) {
  const { opening, ref, observedBalanceCents, adjustmentsSeen, view } = await planCorrection(
    db,
    userId,
    id,
    observedBalance,
  );
  if (observedBalanceCents === opening.observedBalanceCents) return view.corrected;
  if (announced.balance !== view.corrected.balance || announced.cardTotal !== view.corrected.cardTotal) {
    throw new AppError('balance_changed', 409);
  }

  const { productId, cashWalletId, cardId, currency } = opening;
  // The rule is in the statement: another correction of this row, or a new adjustment on the balance,
  // that lands after the read makes it write nothing.
  const [, written] = await db.batch([
    openSourcesGuard(db, userId, { sources: [ref] }),
    db
      .update(balanceAdjustment)
      .set({
        observedBalanceCents,
        deltaCents: sql`${balanceAdjustment.deltaCents} + ${observedBalanceCents - opening.observedBalanceCents}`,
      })
      .where(
        and(
          eq(balanceAdjustment.id, id),
          eq(balanceAdjustment.userId, userId),
          eq(balanceAdjustment.observedBalanceCents, opening.observedBalanceCents),
          sql`(select count(*) from balance_adjustment as other
            where other.user_id = ${userId} and other.currency = ${currency}
              and other.product_id is ${productId} and other.cash_wallet_id is ${cashWalletId}
              and other.card_id is ${cardId}) = ${adjustmentsSeen}`,
        ),
      )
      .returning({ id: balanceAdjustment.id }),
  ]);
  if (written.length === 0) throw new AppError('balance_changed', 409);
  return view.corrected;
}
