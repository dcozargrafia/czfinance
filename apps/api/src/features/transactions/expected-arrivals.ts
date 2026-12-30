import type { ResolvedSource } from '../accounts/source';
import { matchArrivals, type AwaitedIncome, type IncomeMatch } from '../expected-incomes/income-match';
import { toSettledIncome, type SettledIncome } from '../expected-incomes/settle-expected-income';

type NewRow = {
  id: string;
  type: 'income' | 'expense';
  day: string;
  amountCents: number;
  title?: string | null;
  statementTitle?: string | null;
  description?: string | null;
};

/**
 * The new rows of an import that are an expected income (#247). Only what is written now: a row already
 * recorded was matched, or not, the day it was. Money on a card is a refund or a payment, never one of them.
 */
export function expectedArrivals(source: ResolvedSource, rows: NewRow[], incomes: AwaitedIncome[]) {
  const arrivals = rows.map((row) =>
    row.type === 'income' && source.ref.type !== 'card'
      ? {
          day: row.day,
          amountCents: row.amountCents,
          currency: source.currency,
          text: [row.title, row.statementTitle, row.description].filter(Boolean).join(' '),
        }
      : null,
  );
  return matchArrivals(arrivals, incomes).flatMap((match, index) => (match ? [{ match, id: rows[index]!.id }] : []));
}

/**
 * What the batch settled, from its last statements, the links in order. One that linked nothing lost its
 * date to another income meanwhile.
 */
export const settledBy = (awaited: { match: IncomeMatch }[], results: readonly unknown[]): SettledIncome[] =>
  awaited.flatMap(({ match }, index) => {
    const linked = results[results.length - awaited.length + index] as unknown[];
    return linked.length > 0 ? [toSettledIncome(match)] : [];
  });
