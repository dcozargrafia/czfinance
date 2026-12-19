import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import type { MonthlyTotal } from './monthly-total';

/** Estimated monthly totals, each in its own currency. */
export function MonthlyTotalLabel({ totals }: { totals: MonthlyTotal[] }) {
  if (totals.length === 0) return null;
  return (
    <div className="grid gap-1">
      <span className="label-mono text-muted-foreground">{m.recurring_monthly_total()}</span>
      {totals.map((total) => (
        <p key={total.currency} className="type-heading-sm font-medium tabular-nums text-ink">
          {formatMoney(total.amount, total.currency)}
        </p>
      ))}
    </div>
  );
}
