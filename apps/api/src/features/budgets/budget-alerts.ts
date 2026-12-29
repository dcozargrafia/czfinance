import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { categoryName } from '../categories/category-display';
import { category } from '../categories/category.schema';
import type { BudgetAlert } from '../push/push-copy';
import { requireSettings } from '../settings/get-settings';
import { budget } from './budget.schema';
import { budgetProgress } from './budget-progress';
import { spendingKey, spentThisMonth } from './budget-spending';

/**
 * Claims the thresholds the budgets of these categories crossed this month and did not announce yet:
 * 80% (close) and 100% (over), once per budget and month. Each claim is one conditional UPDATE, so
 * two writes racing on the same budget announce it once. `hasDevices` runs only when a threshold is
 * due: without a device nothing is claimed, so the next expense in the band still alerts once the
 * user enables notifications. An expense that jumps past 100% claims both and announces only 100%;
 * spending going back down in the same month announces nothing again. Changing the budget starts over
 * (`set-budget.ts`).
 */
export async function claimBudgetAlerts(
  db: Db,
  userId: string,
  locale: Locale,
  categoryIds: string[],
  hasDevices: () => Promise<boolean>,
): Promise<BudgetAlert[]> {
  const ids = [...new Set(categoryIds)];
  if (ids.length === 0) return [];
  const budgets = await db
    .select({
      id: budget.id,
      categoryId: budget.categoryId,
      currency: budget.currency,
      amountCents: budget.amountCents,
      notified80For: budget.notified80For,
      notified100For: budget.notified100For,
      name: category.name,
      systemKey: category.systemKey,
    })
    .from(budget)
    .innerJoin(category, eq(category.id, budget.categoryId))
    .where(and(eq(budget.userId, userId), inArray(budget.categoryId, ids)));
  if (budgets.length === 0) return [];

  const { timezone } = await requireSettings(db, userId);
  const { month, totals } = await spentThisMonth(db, userId, timezone, ids);
  const due = budgets.flatMap((row): { row: (typeof budgets)[number]; level: BudgetAlert['budget'] }[] => {
    const progress = budgetProgress(row.amountCents, totals.get(spendingKey(row)) ?? 0);
    if (progress.limitCents > 0 && progress.spentCents >= progress.limitCents) {
      return row.notified100For === month ? [] : [{ row, level: 'over' }];
    }
    if (progress.close) return row.notified80For === month ? [] : [{ row, level: 'close' }];
    return [];
  });
  if (due.length === 0 || !(await hasDevices())) return [];

  const claimed = await Promise.all(
    due.map(async ({ row, level }) => {
      const column = level === 'over' ? budget.notified100For : budget.notified80For;
      const [won] = await db
        .update(budget)
        .set(level === 'over' ? { notified80For: month, notified100For: month } : { notified80For: month })
        .where(and(eq(budget.id, row.id), eq(budget.userId, userId), or(isNull(column), ne(column, month))))
        .returning({ id: budget.id });
      return won
        ? [
            {
              budget: level,
              category: categoryName(row, locale),
              categoryId: row.categoryId,
              currency: row.currency,
            } satisfies BudgetAlert,
          ]
        : [];
    }),
  );
  return claimed.flat();
}
