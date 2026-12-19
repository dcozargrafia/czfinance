import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import { budget } from './budget.schema';
import { budgetProgress } from './budget-progress';
import { spendingKey, spentThisMonth } from './budget-spending';

export type BudgetView = {
  id: string;
  categoryId: string;
  currency: string;
  /** What the category may spend in a month. */
  limit: number;
  /** What was already spent in it this month. */
  spent: number;
  /** What is left of the limit; negative when the limit is gone. */
  left: number;
  /** How much of the limit is used. It can go past one. */
  ratio: number;
  /** True when the limit is close. */
  close: boolean;
};

/** The budgets of the user, with what each category has spent this month. */
export async function listBudgets(db: Db, userId: string): Promise<BudgetView[]> {
  const settings = await requireSettings(db, userId);
  const budgets = await db.select().from(budget).where(eq(budget.userId, userId));
  if (budgets.length === 0) return [];

  const { totals } = await spentThisMonth(db, userId, settings.timezone);
  return budgets.map((row) => {
    const progress = budgetProgress(row.amountCents, totals.get(spendingKey(row)) ?? 0);
    return {
      id: row.id,
      categoryId: row.categoryId,
      currency: row.currency,
      limit: fromCents(row.amountCents),
      spent: fromCents(progress.spentCents),
      left: fromCents(progress.leftCents),
      ratio: progress.ratio,
      close: progress.close,
    };
  });
}
