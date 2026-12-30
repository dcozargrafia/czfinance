import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import type { SourceRef } from '../accounts/source';
import type { SourceBills } from '../recurring-expenses/bill-payments';
import { dayWindow, type MovementFingerprint } from './duplicate.ts';
import { heldCharges } from './held-charges';
import { statementText } from './suggest-key';
import { transaction } from './transaction.schema';

/** What an import compares its rows with: the movements and the bank ids the ledger already has. */

export const chunks = <T>(rows: T[], size: number) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, (index + 1) * size));

/**
 * The bills paid with a debit card whose charge the account's statement already brought: they stay on
 * the card, so the account's own movements miss them and importing again would record them twice.
 */
export const joinedOnCards = ({ movements }: SourceBills, ref: SourceRef): MovementFingerprint[] =>
  [...movements.values()]
    .filter((movement) => ref.type === 'product' && movement.cardId !== null && movement.statementTitle !== null)
    .map((movement) => ({
      amountCents: movement.amountCents,
      occurredAt: movement.occurredAt,
      ...statementText({ type: 'expense', ...movement }),
    }));

/** One source's movements, narrowed to the calendar days the batch touches, in the user's timezone. */
export async function existingMovements(
  db: Db,
  userId: string,
  ref: SourceRef,
  rows: { at: Date }[],
  timeZone: string,
): Promise<MovementFingerprint[]> {
  const window = dayWindow(
    timeZone,
    rows.map((row) => row.at),
  );

  const movements = await db
    .select({
      type: transaction.type,
      amountCents: transaction.amountCents,
      occurredAt: transaction.occurredAt,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      description: transaction.description,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        ref.type === 'product'
          ? eq(transaction.productId, ref.id)
          : ref.type === 'card'
            ? eq(transaction.cardId, ref.id)
            : eq(transaction.cashWalletId, ref.id),
        gte(transaction.occurredAt, window.start),
        lt(transaction.occurredAt, window.end),
      ),
    );
  // A renamed movement is still the statement line it came from.
  return movements.map((movement) => ({
    amountCents: movement.amountCents,
    occurredAt: movement.occurredAt,
    ...statementText(movement),
  }));
}

/**
 * The bank ids of this batch that the user already has recorded, on any source and any day: a bank
 * id identifies the movement on its own, so the fingerprint day window cannot narrow it. A charge
 * inside a transfer is recorded too, although it has no movement (#191, #220).
 */
export async function externalIdsTaken(
  db: Db,
  userId: string,
  rows: { externalId: string | null }[],
): Promise<string[]> {
  const ids = [...new Set(rows.flatMap((row) => (row.externalId ? [row.externalId] : [])))];
  if (!ids.length) return [];
  const taken = await db.all<{ externalId: string }>(sql`
    select value as externalId from json_each(${JSON.stringify(ids)})
    where value in (select external_id from ${heldCharges(userId)})
      or exists (
        select 1 from ${transaction}
        where ${transaction.userId} = ${userId} and ${transaction.externalId} = value
      )
  `);
  return taken.map((row) => row.externalId);
}
