import { ChangeBudget, RemoveBudget, SetBudget } from '#/features/budgets/budget-dialogs';
import { budgetLeftLabel } from '#/features/budgets/budget-text';
import type { Budget } from '#/features/budgets/budgets-api';
import { currentLocale, m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import type { BudgetedRow } from './budgeted-spending';
import { longMonth } from './spending-months';

function Figure({ label, value }: { label: string; value: string }) {
  return (
    // A label that wraps on a phone leaves the amounts of its row on one line.
    <div className="grid min-w-0 content-between gap-1">
      <dt className="label-mono text-muted-foreground">{label}</dt>
      <dd className="type-heading-sm font-medium break-words text-ink tabular-nums">{value}</dd>
    </div>
  );
}

/** What can be done with the budget of a category; nothing while nobody knows whether it has one. */
function BudgetActions({ row, currency }: { row: BudgetedRow<Budget>; currency: string }) {
  if (row.budgetCurrency === undefined) return null;
  if (row.budget) {
    return (
      <div className="flex flex-wrap gap-2">
        <ChangeBudget budget={row.budget} name={row.name} />
        <RemoveBudget budget={row.budget} />
      </div>
    );
  }
  // One budget per category: setting one here would take it away from its own currency.
  if (row.budgetCurrency !== null) {
    return <p className="text-sm text-muted-foreground">{m.budgets_elsewhere({ currency: row.budgetCurrency })}</p>;
  }
  return (
    <div>
      <SetBudget category={{ id: row.categoryId, name: row.name }} currency={currency} />
    </div>
  );
}

/** The chosen category under its chart: its month, its usual month and its budget. */
export function CategoryFigures({
  row,
  currency,
  month,
}: {
  row: BudgetedRow<Budget>;
  currency: string;
  month: string;
}) {
  const money = (amount: number) => formatMoney(amount, currency);
  const { budget } = row;
  return (
    <div className="grid gap-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 border-y border-line py-4 md:grid-cols-4">
        <Figure
          label={m.spending_month_so_far({ month: longMonth(month, currentLocale()) })}
          value={money(row.amount)}
        />
        <Figure label={m.spending_average()} value={row.average === null ? '-' : money(row.average)} />
        {budget && (
          <>
            <Figure label={m.budgets_monthly()} value={money(budget.limit)} />
            <Figure label={budgetLeftLabel(budget.left)} value={money(Math.abs(budget.left))} />
          </>
        )}
      </dl>
      <BudgetActions key={row.categoryId} row={row} currency={currency} />
    </div>
  );
}
