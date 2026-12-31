import { and, eq, gte, isNotNull, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range';
import { AppError, failedWith } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { card } from '../accounts/account.schema';
import type { ResolvedSource } from '../accounts/source';
import { transaction } from '../transactions/transaction.schema';
import { BILL_WINDOW_DAYS, shiftDay, type Bill, type BillCandidate } from './bill-match';
import { joinedAt } from './joined-at';
import { nextDueDate } from './next-due-date';
import { recurringExpense } from './recurring-expense.schema';
import { guardedDueDate, isScheduleGuard } from './same-schedule';

type LinkedMovement = Pick<
  typeof transaction.$inferSelect,
  'id' | 'amountCents' | 'occurredAt' | 'title' | 'statementTitle' | 'description' | 'cardId' | 'categoryId'
>;

/** The bills of a source, and what the import needs from the movements already linked to them. */
export type SourceBills = {
  bills: (Bill & { categoryId: string })[];
  movements: Map<string, LinkedMovement>;
};

/** The source itself and, for an account, its debit cards: the bank brings their charges on the account. */
const paidFrom = (source: ResolvedSource, table: typeof transaction | typeof recurringExpense) => {
  if (source.ref.type === 'cash_wallet') return eq(table.cashWalletId, source.ref.id);
  if (source.ref.type === 'card') return eq(table.cardId, source.ref.id);
  return or(eq(table.productId, source.ref.id), and(eq(card.productId, source.ref.id), eq(card.kind, 'debit')));
};

/**
 * The user's bills in the source's currency, and the expenses recorded from them on this source since
 * the first day of the batch, for `toSourceBills`. Two statements, for the one batch the import reads with.
 */
export function billQueries(db: Db, userId: string, source: ResolvedSource, timeZone: string, firstDay: string) {
  const since = startOfDayIn(timeZone, shiftDay(firstDay, -BILL_WINDOW_DAYS));
  return [
    db
      .select({ bill: recurringExpense, here: sql<number>`(${paidFrom(source, recurringExpense)}) is true` })
      .from(recurringExpense)
      .leftJoin(card, eq(card.id, recurringExpense.cardId))
      .where(and(eq(recurringExpense.userId, userId), eq(recurringExpense.currency, source.currency))),
    db
      .select({
        id: transaction.id,
        recurringExpenseId: transaction.recurringExpenseId,
        paidDueOn: transaction.paidDueOn,
        amountCents: transaction.amountCents,
        occurredAt: transaction.occurredAt,
        title: transaction.title,
        statementTitle: transaction.statementTitle,
        description: transaction.description,
        cardId: transaction.cardId,
        categoryId: transaction.categoryId,
        externalId: transaction.externalId,
      })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .where(
        and(
          eq(transaction.userId, userId),
          eq(transaction.type, 'expense'),
          eq(transaction.currency, source.currency),
          isNotNull(transaction.recurringExpenseId),
          gte(transaction.occurredAt, since),
          paidFrom(source, transaction),
        ),
      ),
  ] as const;
}

type BillReads = ReturnType<typeof billQueries>;

export function toSourceBills(
  timeZone: string,
  bills: Awaited<BillReads[0]>,
  linked: Awaited<BillReads[1]>,
): SourceBills {
  return {
    bills: bills.map(({ bill, here }) => ({
      id: bill.id,
      name: bill.name,
      amountCents: bill.amountCents,
      startsOn: bill.startsOn,
      nextDueOn: bill.nextDueOn,
      frequency: bill.frequency,
      categoryId: bill.categoryId,
      payable: bill.active && Boolean(here),
      movements: linked
        .filter((movement) => movement.recurringExpenseId === bill.id)
        .map((movement) => ({
          id: movement.id,
          day: todayIn(timeZone, movement.occurredAt),
          paidDueOn: movement.paidDueOn,
          amountCents: movement.amountCents,
          fromStatement: movement.statementTitle !== null || movement.externalId !== null,
        })),
    })),
    movements: new Map(linked.map((movement) => [movement.id, movement])),
  };
}

/** One bill a row may be, as the preview shows it. */
export type BillMatchView = {
  /** What a row's `bill` takes to pick this one. */
  key: string;
  name: string;
  /** The due date it would pay; null when the expense is already recorded. */
  dueOn: string | null;
  /** The day the expense was recorded; null when the bill still waits. */
  recordedOn: string | null;
  /** What the bill expects, or what was recorded. */
  amount: number;
  /** The amount is the same or the bank names it, and no other bill fits as well. */
  suggested: boolean;
};

export const toBillMatchView = (candidate: BillCandidate): BillMatchView => ({
  key: candidate.key,
  name: candidate.bill.name,
  dueOn: candidate.dueOn,
  recordedOn: candidate.movement?.day ?? null,
  amount: fromCents(candidate.amountCents),
  suggested: candidate.suggested,
});

/** What the user picked for each row, checked against what the rows may be now. */
export type BillPlan = {
  picks: (BillCandidate | undefined)[];
  /** Each bill paid, with the date it was on and the one after its last payment. */
  advances: (Pick<Bill, 'id' | 'startsOn' | 'frequency'> & { from: string; to: string })[];
};

/**
 * Refuses a pick that is no longer possible, two charges for one target, and a due date paid while
 * an earlier one waits: moving past that one would skip it without telling the user.
 */
export function planBills(chosen: (string | undefined)[], candidates: BillCandidate[][]): BillPlan {
  const used = new Set<string>();
  const paid = new Map<string, { bill: Bill; dates: Set<string> }>();
  const picks = chosen.map((key, index) => {
    if (!key) return undefined;
    const pick = candidates[index]!.find((candidate) => candidate.key === key);
    if (!pick) throw new AppError('bill_changed', 409);
    if (used.has(key)) throw new AppError('bill_paid_twice');
    used.add(key);
    if (pick.dueOn) {
      const entry = paid.get(pick.bill.id) ?? { bill: pick.bill, dates: new Set<string>() };
      entry.dates.add(pick.dueOn);
      paid.set(pick.bill.id, entry);
    }
    return pick;
  });
  const advances = [...paid.values()].map(({ bill, dates }) => {
    let to = bill.nextDueOn;
    for (let count = 0; count < dates.size; count += 1) {
      if (!dates.has(to)) throw new AppError('bill_earlier_due');
      to = nextDueDate(bill.startsOn, to, bill.frequency);
    }
    return { id: bill.id, startsOn: bill.startsOn, frequency: bill.frequency, from: bill.nextDueOn, to };
  });
  return { picks, advances };
}

/** Moves a paid bill to its next date, or fails the whole batch when somebody moved or edited it first. */
export const advanceBill = (
  db: Db,
  userId: string,
  { id, startsOn, frequency, from, to }: BillPlan['advances'][number],
) =>
  db
    .update(recurringExpense)
    .set({ nextDueOn: guardedDueDate(recurringExpense, { startsOn, frequency, nextDueOn: from }, to) })
    .where(and(eq(recurringExpense.id, id), eq(recurringExpense.userId, userId)));

/**
 * Joins the bank's charge to the expense already recorded: the bank is right about the amount and
 * the day (`joinedAt` picks the time), the user about the title and the category. The statement text
 * and the bank id are what makes a later import recognise it. Guarded like `advanceBill`: a charge
 * already joined fails.
 */
export const joinCharge = (
  db: Db,
  userId: string,
  movement: Pick<LinkedMovement, 'id' | 'description' | 'occurredAt'>,
  charge: {
    amountCents: number;
    at: Date;
    statementTitle: string;
    statementFullText: string | null;
    description: string | null;
    externalId: string | null;
  },
  timeZone: string,
) =>
  db
    .update(transaction)
    .set({
      amountCents: sql`case when ${transaction.statementTitle} is null and ${transaction.externalId} is null then ${charge.amountCents} end`,
      occurredAt: joinedAt(timeZone, movement.occurredAt, charge.at),
      statementTitle: charge.statementTitle,
      statementFullText: charge.statementFullText,
      description: movement.description ?? charge.description,
      externalId: charge.externalId,
    })
    .where(and(eq(transaction.id, movement.id), eq(transaction.userId, userId)))
    .returning({ id: transaction.id });

/** Whether a batch failed on one of the two guards above. */
export const isBillGuard = (error: unknown): boolean =>
  isScheduleGuard(error) || failedWith(error, /NOT NULL constraint failed: transaction\.amount_cents/);
