// Joins each category's spending with its budget. Pure and typed by shape, so `node --test` runs it as-is.

type Figures = { amount: number; average: number | null; earlierAmounts: number[] };
type Row = Figures & { categoryId: string; name: string; icon: string | null; color: string | null };
type Block = { currency: string; total: Figures; categories: Row[] };
type History = { earlierMonths: string[]; currencies: Block[] };
type Budget = { categoryId: string; currency: string };
type Category = { id: string; name: string; icon: string | null; color: string | null };

export type BudgetedRow<B extends Budget> = Row & {
  /** The category's budget, when it is in the currency of the block. */
  budget: B | undefined;
  /** The currency of the category's only budget; null without one, undefined while nobody knows. */
  budgetCurrency: string | null | undefined;
};
export type BudgetedBlock<B extends Budget> = Omit<Block, 'categories'> & { categories: BudgetedRow<B>[] };

/** A period that spent nothing. Without a complete month there is no average, as the API says it. */
const nothingSpent = (completeMonths: number): Figures => ({
  amount: 0,
  average: completeMonths === 0 ? null : 0,
  earlierAmounts: Array.from({ length: completeMonths }, () => 0),
});

/**
 * The blocks of `/spending`: what the API says was spent, then the categories with a budget that spent
 * nothing in the period, at zero. A currency with only budgets gets its own block, in the API's order:
 * the primary one first, the rest alphabetically. `budgets` is undefined when they could not be read,
 * which is not the same as having none.
 */
export function withBudgets<B extends Budget>(
  history: History,
  budgets: B[] | undefined,
  categories: Category[],
  primaryCurrency: string | undefined,
): BudgetedBlock<B>[] {
  const budgetOf = new Map((budgets ?? []).map((budget) => [budget.categoryId, budget]));
  const infoOf = new Map(categories.map((category) => [category.id, category]));
  const empty = nothingSpent(history.earlierMonths.length);

  const known = new Set(history.currencies.map((block) => block.currency));
  const onlyBudgeted = [...new Set((budgets ?? []).map((budget) => budget.currency))].filter(
    (code) => !known.has(code),
  );
  const blocks = [
    ...history.currencies,
    ...onlyBudgeted.map((currency): Block => ({ currency, total: empty, categories: [] })),
  ];

  const budgeted = blocks.map((block) => {
    const spent = new Set(block.categories.map((row) => row.categoryId));
    const unspent = (budgets ?? []).flatMap(({ categoryId, currency }): Row[] => {
      const info = infoOf.get(categoryId);
      if (currency !== block.currency || spent.has(categoryId) || !info) return [];
      return [{ categoryId, name: info.name, icon: info.icon, color: info.color, ...empty }];
    });
    return {
      ...block,
      categories: [...block.categories, ...unspent].map((row) => {
        const budget = budgetOf.get(row.categoryId);
        return {
          ...row,
          budget: budget?.currency === block.currency ? budget : undefined,
          budgetCurrency: budgets && (budget?.currency ?? null),
        };
      }),
    };
  });

  const rank = (currency: string) => (currency === primaryCurrency ? 0 : 1);
  return budgeted
    .filter((block) => block.categories.length > 0)
    .sort((a, b) => rank(a.currency) - rank(b.currency) || a.currency.localeCompare(b.currency));
}
