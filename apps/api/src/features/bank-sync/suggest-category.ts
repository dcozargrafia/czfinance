import { learnedPicks, type RowText } from '../transactions/suggest-key';

type MovementType = 'income' | 'expense';

/** An accepted bank row, with the category its movement carries today. */
export type LearnedMovement = RowText & {
  bookedOn: string;
  categoryId: string;
  categoryKind: MovementType;
  /** A system category ("Other expenses", fees, FX) is a default, not the user's choice. */
  system: boolean;
};

/**
 * The category to propose for a pending row (S3–S5), learned from the bank movements the user
 * already accepted: for the same counterparty and type, the category used most often, the most
 * recent on a tie. System categories never count, and a category of the other kind never applies.
 */
export function suggestCategories(history: LearnedMovement[]): (row: RowText) => string | undefined {
  return learnedPicks(
    history
      .filter((movement) => !movement.system && movement.categoryKind === movement.type)
      .map((movement) => ({
        type: movement.type,
        title: movement.title,
        description: movement.description,
        bookedOn: movement.bookedOn,
        pickId: movement.categoryId,
      })),
  );
}
