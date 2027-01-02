import { z } from 'zod';
import { AppError } from '../../shared/errors';
import type { transaction } from '../transactions/transaction.schema';

/**
 * One movement exactly as it was before a transfer absorbed it.
 *
 * Converting deletes the movement: a movement left in the ledger would count as income or expense in
 * every aggregate that reads transactions, and D3 forbids a transfer from being either. "Undo" puts
 * these rows back, so every column a movement can carry is kept, including the ones nothing else reads;
 * `converted-movements.test.ts` fails when a new column is left out.
 *
 * Snapshots written while movements had a contact (before #130) also carry `counterpartyId`: zod strips
 * unknown keys, so they still parse. Making this object strict would stop their Undo.
 */
export const convertedMovement = z.object({
  id: z.string().min(1),
  type: z.enum(['income', 'expense']),
  amountCents: z.number().int().positive(),
  currency: z.string().min(1),
  productId: z.string().nullable(),
  cashWalletId: z.string().nullable(),
  cardId: z.string().nullable(),
  primaryAmountCents: z.number().int().positive().nullable(),
  categoryId: z.string().min(1),
  recurringExpenseId: z.string().nullable(),
  // Snapshots written before a column was kept read it as its default.
  paidDueOn: z.string().nullable().default(null),
  recurringTransferId: z.string().nullable().default(null),
  expectedIncomeId: z.string().nullable().default(null),
  title: z.string().nullable(),
  statementTitle: z.string().nullable().default(null),
  statementFullText: z.string().nullable().default(null),
  description: z.string().nullable(),
  installmentMonths: z.number().int().nullable(),
  // A snapshot written before the flag existed read the movement as counted.
  excluded: z.boolean().default(false),
  refund: z.boolean().default(false),
  occurredAt: z.number().int(),
  externalId: z.string().nullable(),
  createdAt: z.number().int(),
});

export type ConvertedMovement = z.infer<typeof convertedMovement>;

/** What `transfer.converted_from` holds: the movements it replaced, in the order they were read. */
export const convertedFromSnapshot = z.object({ movements: z.array(convertedMovement).min(1) });

export type ConvertedFrom = z.infer<typeof convertedFromSnapshot>;

type MovementRow = typeof transaction.$inferSelect;

/** Movements are always read complete, so the snapshot is a plain projection of the row. */
export function toConvertedMovement(row: MovementRow): ConvertedMovement {
  return {
    id: row.id,
    type: row.type,
    amountCents: row.amountCents,
    currency: row.currency,
    productId: row.productId,
    cashWalletId: row.cashWalletId,
    cardId: row.cardId,
    primaryAmountCents: row.primaryAmountCents,
    categoryId: row.categoryId,
    recurringExpenseId: row.recurringExpenseId,
    paidDueOn: row.paidDueOn,
    recurringTransferId: row.recurringTransferId,
    expectedIncomeId: row.expectedIncomeId,
    title: row.title,
    statementTitle: row.statementTitle,
    statementFullText: row.statementFullText,
    description: row.description,
    installmentMonths: row.installmentMonths,
    excluded: row.excluded,
    refund: row.refund,
    occurredAt: row.occurredAt.getTime(),
    externalId: row.externalId,
    createdAt: row.createdAt.getTime(),
  };
}

export function serialiseConvertedFrom(movements: MovementRow[]): ConvertedFrom {
  return convertedFromSnapshot.parse({ movements: movements.map(toConvertedMovement) });
}

/** The rows to write back, with their original ids so links elsewhere point where they did before. */
export function restoredRows(snapshot: ConvertedFrom, userId: string): (typeof transaction.$inferInsert)[] {
  return snapshot.movements.map((m) => ({
    id: m.id,
    userId,
    type: m.type,
    amountCents: m.amountCents,
    currency: m.currency,
    productId: m.productId,
    cashWalletId: m.cashWalletId,
    cardId: m.cardId,
    primaryAmountCents: m.primaryAmountCents,
    categoryId: m.categoryId,
    recurringExpenseId: m.recurringExpenseId,
    paidDueOn: m.paidDueOn,
    recurringTransferId: m.recurringTransferId,
    expectedIncomeId: m.expectedIncomeId,
    title: m.title,
    statementTitle: m.statementTitle,
    statementFullText: m.statementFullText,
    description: m.description,
    installmentMonths: m.installmentMonths,
    excluded: m.excluded,
    refund: m.refund,
    occurredAt: new Date(m.occurredAt),
    externalId: m.externalId,
    createdAt: new Date(m.createdAt),
  }));
}

/** The movements a transfer replaced, for a reader that only looks: none when there is no snapshot it can read. */
export const movementsOf = (stored: string | null): ConvertedMovement[] =>
  (stored && convertedFromSnapshot.safeParse(JSON.parse(stored)).data?.movements) || [];

/**
 * Reads the snapshot back. A transfer that never absorbed a movement has none to restore, and a
 * snapshot written by an older shape is treated the same way rather than restored partially.
 */
export function parseConvertedFrom(stored: string | null): ConvertedFrom {
  if (!stored) throw new AppError('transfer_not_converted', 409);
  const parsed = convertedFromSnapshot.safeParse(JSON.parse(stored));
  if (!parsed.success) throw new AppError('transfer_not_converted', 409);
  return parsed.data;
}
