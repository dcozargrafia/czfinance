import { z } from 'zod';
import type { Db } from '../../db';
import type { PushEffects } from '../push/send-push';
import { isoDateTime } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { currencyCode, fromCents, moneyAmount, toCents } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceKey, sourceRef } from '../accounts/source';
import { cardDebtOf, computeBalancesAt } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { systemCategoryId } from '../categories/system-categories';
import { assertCurrencyEnabled } from '../settings/get-settings';
import { transaction } from '../transactions/transaction.schema';
import { settleForeignDebt } from './fx-settlement';
import { settleRecurringTransfer } from './settle-recurring-transfer';
import { transfer } from './transfer.schema';

export const createTransferInput = z.object({
  from: sourceRef.extend({ type: z.enum(['product', 'cash_wallet']) }).describe('Origin: a product or cash wallet'),
  to: sourceRef.describe('Destination: a product, cash wallet or credit card (card payment)'),
  amount: moneyAmount.describe('Decimal amount (not cents) leaving the origin, in its currency, fee excluded'),
  receivedAmount: moneyAmount
    .optional()
    .describe('Amount that arrived, in the destination currency. Required when currencies differ.'),
  debtCurrency: currencyCode
    .optional()
    .describe("Card payments only: which debt currency is paid (defaults to the card's)"),
  fee: moneyAmount.optional().describe('Bank fee on the origin, in its currency'),
  note: z.string().trim().max(200).optional(),
  sentAt: isoDateTime.optional().describe('ISO 8601 datetime; defaults to now'),
  inTransit: z.boolean().optional().describe('True while the money has not arrived (e.g. an interbank transfer)'),
});

export type CreateTransferInput = z.infer<typeof createTransferInput>;

export type TransferRowOptions = {
  /** Balances read as if this transfer did not exist, so an edit recomputes from the state before it. */
  excludeTransferId?: string;
  /** The movements this transfer replaces: they paid the same debt, so they cannot count beside it. */
  excludeTransactionIds?: string[];
  /** An edit keeps the arrival it already had instead of taking the sending date. */
  receivedAt?: Date | null;
};

/** The rows a transfer writes: the transfer itself and the fee and FX entries it links on the origin. */
export async function transferRows(
  db: Db,
  userId: string,
  id: string,
  input: CreateTransferInput,
  options: TransferRowOptions & { now?: Date } = {},
) {
  const sentAt = input.sentAt ? new Date(input.sentAt) : (options.now ?? new Date());
  const receivedAt = options.receivedAt === undefined ? (input.inTransit ? null : sentAt) : options.receivedAt;
  if (receivedAt && receivedAt < sentAt) throw new AppError('invalid_input', 400);

  const [from, to] = await Promise.all([resolveSource(db, userId, input.from), resolveSource(db, userId, input.to)]);
  if (sourceKey(from.ref) === sourceKey(to.ref)) throw new AppError('same_source');
  if (to.ref.type === 'card' && to.cardKind !== 'credit') throw new AppError('credit_card_required');

  const receivedCurrency = to.ref.type === 'card' ? (input.debtCurrency ?? to.currency) : to.currency;
  if (receivedCurrency !== to.currency) await assertCurrencyEnabled(db, userId, receivedCurrency);

  const paidCents = toCents(input.amount);
  const sameCurrency = receivedCurrency === from.currency;
  if (!sameCurrency && !input.receivedAmount) throw new AppError('received_amount_required');
  const receivedCents = sameCurrency ? paidCents : toCents(input.receivedAmount!);

  // Paying foreign card debt from the card's own currency settles cost basis and may leave an FX difference.
  let costBasis: number | null = null;
  let fxDifference = 0;
  if (to.ref.type === 'card' && receivedCurrency !== to.currency) {
    const at = receivedAt ?? sentAt;
    const ledger = await getLedger(db, userId, options.excludeTransferId, options.excludeTransactionIds);
    const debt = cardDebtOf(computeBalancesAt({ ...ledger, at }), to.ref.id, receivedCurrency);
    // Unreceived payments do not reduce ledger debt yet, but they have already priced part of it.
    for (const pending of ledger.transfers) {
      if (
        pending.toCardId === to.ref.id &&
        pending.receivedCurrency === receivedCurrency &&
        !pending.receivedAt &&
        pending.sentAt <= at
      ) {
        debt.units -= pending.receivedAmountCents;
        debt.basis -= pending.costBasisCents ?? 0;
      }
    }
    const originIsPrimary = from.currency === to.currency;
    const settled = settleForeignDebt({
      outstandingUnits: debt.units,
      outstandingBasis: debt.basis,
      paidUnits: receivedCents,
      // shortcut: no FX difference or prepayment valuation from a third currency (design D7).
      paidPrimary: originIsPrimary ? paidCents : 0,
    });
    costBasis = settled.costBasis;
    if (originIsPrimary) fxDifference = settled.difference;
  }

  const origin = sourceColumns(from.ref);
  const destination = sourceColumns(to.ref);
  const feeCents = input.fee ? toCents(input.fee) : null;

  // Fee and FX difference are transactions on the origin, linked to the transfer.
  const linked: (typeof transaction.$inferInsert)[] = [];
  const link = async (type: 'income' | 'expense', amountCents: number, key: 'bank_fees' | 'fx_loss' | 'fx_gain') =>
    linked.push({
      userId,
      type,
      amountCents,
      currency: from.currency,
      ...origin,
      categoryId: await systemCategoryId(db, userId, key),
      transferId: id,
      occurredAt: sentAt,
    });
  if (feeCents) await link('expense', feeCents, 'bank_fees');
  if (fxDifference > 0) await link('expense', fxDifference, 'fx_loss');
  if (fxDifference < 0) await link('income', -fxDifference, 'fx_gain');

  const values: typeof transfer.$inferInsert = {
    id,
    userId,
    fromProductId: origin.productId,
    fromCashWalletId: origin.cashWalletId,
    toProductId: destination.productId,
    toCashWalletId: destination.cashWalletId,
    toCardId: destination.cardId,
    sentAmountCents: paidCents - fxDifference,
    sentCurrency: from.currency,
    receivedAmountCents: receivedCents,
    receivedCurrency,
    feeCents,
    costBasisCents: costBasis,
    note: input.note || null,
    sentAt,
    receivedAt,
  };
  return { values, linked, fxDifference, feeCents };
}

export async function createTransfer(
  db: Db,
  userId: string,
  input: CreateTransferInput,
  effects?: PushEffects,
  now = new Date(),
) {
  const id = crypto.randomUUID();
  const { values, linked, fxDifference, feeCents } = await transferRows(db, userId, id, input, { now });
  const insertTransfer = db.insert(transfer).values(values);
  // One batch: the transfer and its linked entries are written together or not at all.
  await db.batch([
    openSourcesGuard(db, userId, { sources: [input.from, input.to] }),
    insertTransfer,
    ...(linked.length ? [db.insert(transaction).values(linked)] : []),
  ]);
  const settledRecurring = await settleRecurringTransfer(db, userId, values);
  await effects?.notify('transfer');
  return {
    id,
    fxDifference: fromCents(fxDifference),
    fee: feeCents === null ? null : fromCents(feeCents),
    settledRecurring,
  };
}
