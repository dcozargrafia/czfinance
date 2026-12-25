import { and, asc, eq, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { requireSettings } from '../settings/get-settings';
import { goalView, type GoalView } from './goal-view';
import { savingsContribution, savingsGoal } from './savings-goal.schema';

/** The goals of the user, with what each one holds today. */
export async function listGoals(db: Db, userId: string, today?: string): Promise<GoalView[]> {
  const day = today ?? todayIn((await requireSettings(db, userId)).timezone);
  const activeOwned = and(eq(savingsGoal.userId, userId), eq(savingsGoal.active, true));
  const [goals, contributions] = await Promise.all([
    db.select().from(savingsGoal).where(activeOwned).orderBy(asc(savingsGoal.createdAt)),
    db
      .select({ goalId: savingsContribution.goalId, cents: sql<number>`sum(${savingsContribution.amountCents})` })
      .from(savingsGoal)
      .innerJoin(
        savingsContribution,
        and(eq(savingsContribution.goalId, savingsGoal.id), eq(savingsContribution.userId, userId)),
      )
      .where(and(activeOwned, lte(savingsContribution.contributedOn, day)))
      .groupBy(savingsContribution.goalId),
  ]);
  const totals = new Map(contributions.map((row) => [row.goalId, Number(row.cents ?? 0)]));
  return goals.map((goal) => goalView(goal, totals.get(goal.id) ?? 0, day));
}
