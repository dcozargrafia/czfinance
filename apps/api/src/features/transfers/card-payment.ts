import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { sourceColumns, type ResolvedSource } from '../accounts/source';
import { transaction } from '../transactions/transaction.schema';
import { arrivalOf, noteFrom } from './convert-to-transfer';
import { serialiseConvertedFrom } from './converted-movements';
import { transfer } from './transfer.schema';

type Movement = typeof transaction.$inferSelect;

/** A row of an import, with what its movement would have been booked with. */
type PaymentRow = Pick<
  Movement,
  | 'type'
  | 'amountCents'
  | 'title'
  | 'statementTitle'
  | 'statementFullText'
  | 'description'
  | 'categoryId'
  | 'occurredAt'
  | 'externalId'
>;

/**
 * The transfer a row of an import makes with the movement on the other side of a card payment (#244), as
 * converting the two would: the row is never written as a movement, but Undo gives it back with the other.
 * Both are in the card's currency, so nothing has to be read first (`cardPaymentsQuery`) and an import with
 * many payments is still one batch.
 */
export function cardPayment(db: Db, userId: string, source: ResolvedSource, row: PaymentRow, other: Movement) {
  const movement: Movement = {
    ...row,
    id: crypto.randomUUID(),
    userId,
    currency: source.currency,
    ...sourceColumns(source.ref),
    primaryAmountCents: null,
    recurringExpenseId: null,
    expectedIncomeId: null,
    paidDueOn: null,
    recurringTransferId: null,
    transferId: null,
    installmentMonths: null,
    excluded: false,
    refund: false,
    createdAt: new Date(),
  };
  const [paid, received] = row.type === 'expense' ? [movement, other] : [other, movement];
  return [
    db.insert(transfer).values({
      userId,
      fromProductId: paid.productId,
      fromCashWalletId: paid.cashWalletId,
      toCardId: received.cardId,
      sentAmountCents: paid.amountCents,
      sentCurrency: paid.currency,
      receivedAmountCents: received.amountCents,
      receivedCurrency: received.currency,
      note: noteFrom(paid),
      convertedFrom: JSON.stringify(serialiseConvertedFrom([other, movement])),
      sentAt: paid.occurredAt,
      // Each side keeps its own day, so the debt stays what the two movements made it.
      receivedAt: arrivalOf(paid, received),
    }),
    db.delete(transaction).where(and(eq(transaction.id, other.id), eq(transaction.userId, userId))),
  ];
}
