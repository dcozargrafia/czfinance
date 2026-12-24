import { and, eq, isNotNull, ne } from 'drizzle-orm';
import type { Db } from '../../db';
import { learnedPicks, statementText, type RowText } from './suggest-key';
import { transaction } from './transaction.schema';

/** A movement whose title the user changed from what its statement said. */
export type RenamedMovement = {
  type: 'income' | 'expense';
  title: string;
  statementTitle: string;
  description: string | null;
  bookedOn: string;
};

/**
 * The title to propose for a pending row (#131), learned from the movements the user renamed: for
 * the same counterparty and type, the title given most often, the most recent on a tie. Only a
 * rename teaches: a movement left with its statement text would outvote the name the user chose.
 */
export function suggestTitles(history: RenamedMovement[]): (row: RowText) => string | undefined {
  return learnedPicks(
    history
      .filter((movement) => movement.title !== movement.statementTitle)
      .map((movement) => ({ ...statementText(movement), bookedOn: movement.bookedOn, pickId: movement.title })),
  );
}

/** The title suggestion of the user's history: every renamed movement, in one statement. */
export async function titleSuggestion(db: Db, userId: string): Promise<(row: RowText) => string | undefined> {
  const movements = await db
    .select({
      type: transaction.type,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      description: transaction.description,
      occurredAt: transaction.occurredAt,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        isNotNull(transaction.statementTitle),
        isNotNull(transaction.title),
        ne(transaction.title, transaction.statementTitle),
      ),
    );
  return suggestTitles(
    movements.flatMap(({ title, statementTitle, occurredAt, ...movement }) =>
      title && statementTitle !== null
        ? [{ ...movement, title, statementTitle, bookedOn: occurredAt.toISOString() }]
        : [],
    ),
  );
}
