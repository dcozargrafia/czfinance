import { and, asc, eq, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { requireSettings } from '../settings/get-settings';
import { goalProgress } from './goal-progress';
import { goalView, type GoalView } from './goal-view';
import { savingsContribution, savingsGoal } from './savings-goal.schema';

/** Internal savings-goal view kept in integer cents for domain use cases. */
export type GoalCentsView = {
  id: string;
  currency: string;
  targetCents: number;
  contributedCents: number;
  monthsLeft: number | null;
};

async function loadGoalsAndTotals(db: Db, userId: string, today?: string) {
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
  return { day, goals, totals };
}

/** Internal query returning active goals in integer cents without decimal round-trips. */
export async function listGoalsCents(db: Db, userId: string, today?: string): Promise<GoalCentsView[]> {
  const { day, goals, totals } = await loadGoalsAndTotals(db, userId, today);
  return goals.map((goal) => {
    const contributedCents = totals.get(goal.id) ?? 0;
    const { monthsLeft } = goalProgress(
      { targetCents: goal.targetCents, contributedCents, targetDate: goal.targetDate },
      day,
    );
    return { id: goal.id, currency: goal.currency, targetCents: goal.targetCents, contributedCents, monthsLeft };
  });
}

/** The goals of the user, with what each one holds today. */
export async function listGoals(db: Db, userId: string, today?: string): Promise<GoalView[]> {
  const { day, goals, totals } = await loadGoalsAndTotals(db, userId, today);
  return goals.map((goal) => goalView(goal, totals.get(goal.id) ?? 0, day));
}
