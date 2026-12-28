import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db';
import { category } from '../categories/category.schema';
import { learnedPicks, statementText, type RowText } from './suggest-key';
import { transaction } from './transaction.schema';

type MovementType = 'income' | 'expense';

/** A recorded movement, with the category the user chose for it. */
export type CategorizedMovement = {
  type: MovementType;
  title: string | null;
  statementTitle: string | null;
  description: string | null;
  externalId: string | null;
  bookedOn: string;
  categoryId: string;
  categoryKind: MovementType;
};

/**
 * The text a movement teaches with. In one recorded by hand the description is the user's own note
 * and not a counterparty, so its title is what names it.
 */
function learnedText(movement: CategorizedMovement): RowText {
  const text = statementText(movement);
  const byHand = movement.statementTitle === null && movement.externalId === null;
  return byHand && text.title ? { ...text, description: null } : text;
}

/**
 * The category to propose for a row about to be booked (S3-S5, #175), learned from every movement
 * the user categorized, whatever its origin: for the same counterparty and type, the category used
 * most often, the most recent on a tie. System categories never count, and a category of the other
 * kind never applies.
 */
export function suggestCategories(history: CategorizedMovement[]): (row: RowText) => string | undefined {
  return learnedPicks(
    history
      .filter((movement) => movement.categoryKind === movement.type)
      .map((movement) => ({
        ...learnedText(movement),
        bookedOn: movement.bookedOn,
        pickId: movement.categoryId,
      })),
  );
}

/** The category suggestion of the user's history, in one statement: the inbox and the import share it. */
export async function categorySuggestion(db: Db, userId: string): Promise<(row: RowText) => string | undefined> {
  const movements = await db
    .select({
      type: transaction.type,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      description: transaction.description,
      externalId: transaction.externalId,
      occurredAt: transaction.occurredAt,
      categoryId: category.id,
      categoryKind: category.kind,
    })
    .from(transaction)
    .innerJoin(category, and(eq(category.id, transaction.categoryId), eq(category.userId, userId)))
    // A system category ("Other expenses", fees, FX) is a default, not the user's choice.
    .where(and(eq(transaction.userId, userId), isNull(category.systemKey)));
  return suggestCategories(
    movements.map(({ occurredAt, ...movement }) => ({
      ...movement,
      bookedOn: occurredAt.toISOString(),
    })),
  );
}
