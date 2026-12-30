import { cardPayments } from './card-payments.ts';
import type { CardCycle } from './list-card-cycles';
import { dueOnAfter } from './statement-dates.ts';

/** A card payment whose day is known and whose amount is not, so no forecast can count it (design D16). */
export type UncountedCardPayment = {
  cardId: string;
  name: string;
  dueOn: string;
  /** `missing`: the cut passed and the user can record its statement. `open`: the cut is still to come. */
  statement: 'missing' | 'open';
};

type Cycle = Pick<
  CardCycle,
  'id' | 'name' | 'lastCutOn' | 'dueOn' | 'statementDay' | 'dueDay' | 'statement' | 'statementMissing'
>;

/**
 * The payments of a card up to `end` that nobody can put an amount on yet. The debt is never turned
 * into one (D16): it only says whether there is anything to ask for beyond the statement already known.
 */
export function uncountedCardPayments(card: Cycle, debtCents: number, end: string): UncountedCardPayment[] {
  if (debtCents <= (card.statement?.remainingCents ?? 0)) return [];
  const named = { cardId: card.id, name: card.name };
  const missing = cardPayments(card)
    .filter(({ remainingCents }) => remainingCents === null)
    .map(({ dueOn }) => ({ ...named, dueOn, statement: 'missing' as const }));
  const nextCutOn = card.lastCutOn && card.statementDay ? dueOnAfter(card.lastCutOn, card.statementDay) : null;
  const nextDueOn = nextCutOn && card.dueDay ? dueOnAfter(nextCutOn, card.dueDay) : null;
  const open = nextDueOn ? [{ ...named, dueOn: nextDueOn, statement: 'open' as const }] : [];
  return [...missing, ...open].filter(({ dueOn }) => dueOn <= end);
}
