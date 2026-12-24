import { and, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../../db';
import { learnedPicks, statementText, type RowText } from './suggest-key';
import { transaction } from './transaction.schema';

/** A recorded movement that carries a contact: what the contact suggestion learns from. */
export type LearnedContact = RowText & { bookedOn: string; counterpartyId: string };

/**
 * The contact to propose for a pending row, learned from the movements that carry one: for the
 * same counterparty and type, the contact used most often, the most recent on a tie. Every recorded
 * movement teaches, whatever brought the contact in (a bank row, a statement import or the form).
 */
export function suggestContacts(history: LearnedContact[]): (row: RowText) => string | undefined {
  return learnedPicks(history.map((movement) => ({ ...movement, pickId: movement.counterpartyId })));
}

/**
 * The contact suggestion of the user's history: every movement that carries a contact, with the
 * statement text its counterparty came with (renamed or not), in one statement.
 */
export async function contactSuggestion(db: Db, userId: string): Promise<(row: RowText) => string | undefined> {
  const movements = await db
    .select({
      type: transaction.type,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      description: transaction.description,
      occurredAt: transaction.occurredAt,
      counterpartyId: transaction.counterpartyId,
    })
    .from(transaction)
    .where(and(eq(transaction.userId, userId), isNotNull(transaction.counterpartyId)));
  return suggestContacts(
    movements.flatMap((movement) =>
      movement.counterpartyId
        ? [
            {
              ...statementText(movement),
              bookedOn: movement.occurredAt.toISOString(),
              counterpartyId: movement.counterpartyId,
            },
          ]
        : [],
    ),
  );
}
