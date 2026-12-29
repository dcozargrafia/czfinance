/** One payment a credit card still waits for, on the day it must be made. */
export type CardPayment = {
  /** The cut whose statement asks for it: with the card, it names the payment. */
  closedOn: string;
  dueOn: string;
  /** What is left to pay; null when the statement of that cut is not recorded, so nobody knows it. */
  remainingCents: number | null;
};

/** What the rule reads of a card's cycle. */
type Cycle = {
  lastCutOn: string | null;
  dueOn: string | null;
  statement: { closedOn: string; dueOn: string; remainingCents: number } | null;
  statementMissing: boolean;
};

/**
 * The payments a card still waits for, earliest first. A statement already paid asks for nothing.
 * While the last cut has no statement, its payment day stands without an amount, and an earlier
 * statement still unpaid keeps its own date and amount: the two never mix.
 */
export function cardPayments({ lastCutOn, dueOn, statement, statementMissing }: Cycle): CardPayment[] {
  const payments: CardPayment[] = [];
  if (statement && statement.remainingCents > 0) {
    const { closedOn, dueOn: statementDueOn, remainingCents } = statement;
    payments.push({ closedOn, dueOn: statementDueOn, remainingCents });
  }
  if (statementMissing && lastCutOn && dueOn) payments.push({ closedOn: lastCutOn, dueOn, remainingCents: null });
  return payments.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}
