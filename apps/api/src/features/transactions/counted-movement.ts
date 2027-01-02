import { and, eq, or, sql } from 'drizzle-orm';
import { movementAmount } from './card-currency.ts';
import { transaction } from './transaction.schema.ts';

/**
 * How a movement counts as income or spending, in one place (design D3). A refund is money that came
 * in, so its `type` stays `income` for every balance and debt, but it counts as less spending in its
 * expense category. Whatever adds up income or spending reads it from here, never from `type`, or two
 * screens give different figures. The forecast's pace is the one exception: it reads expenses alone.
 */

type MovementType = 'income' | 'expense';

/** The side a movement counts on, which is also the kind of its category. */
export const countedType = ({ type, refund }: { type: MovementType; refund?: boolean }): MovementType =>
  refund ? 'expense' : type;

/** `countedType` for a query. */
export const countedTypeSql = sql<MovementType>`case when ${transaction.refund} then 'expense' else ${transaction.type} end`;

/** What a movement adds to its side, in cents of `movementCurrency`: a refund takes away. Same joins as `card-currency.ts`. */
export const countedAmount = sql<number>`case when ${transaction.refund} then -${movementAmount} else ${movementAmount} end`;

/** The movements that make up what was spent: the expenses and the refunds that count. */
export const isSpending = and(
  eq(transaction.excluded, false),
  or(eq(transaction.type, 'expense'), eq(transaction.refund, true)),
);
