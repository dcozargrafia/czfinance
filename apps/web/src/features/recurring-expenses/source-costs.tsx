import { sourceKey, type SourceRef } from '#/features/accounts/sources';
import { useCategories } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { frequencies } from '#/shared/recurring-form';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, rowsClass } from '@dqfinance/ui/page';
import { useRecurringExpenses } from './recurring-expenses-api';
import { NewRecurringForm } from './new-recurring-form';

/**
 * The costs of one source, for its detail page: the recurring expenses paid with it, and the same
 * new-recurring form prefilled with the source and the system bank-fees category. The heading is
 * only drawn when it shares a section with the yield figures, so it never repeats the section label.
 */
export function SourceCosts({ sourceRef, heading = true }: { sourceRef: SourceRef; heading?: boolean }) {
  const all = useRecurringExpenses(false);
  const categories = useCategories('expense', true);
  const bankFees = (categories.data ?? []).find((category) => category.systemKey === 'bank_fees');
  const costs = (all.data ?? []).filter(
    (item) => item.source.type === sourceRef.type && item.source.id === sourceRef.id,
  );

  return (
    <div className="grid content-start gap-5">
      <div className={heading ? 'flex flex-wrap items-center justify-between gap-3' : 'flex justify-end'}>
        {heading && (
          <h3>
            <Eyebrow>{m.source_costs()}</Eyebrow>
          </h3>
        )}
        <DialogPanel trigger={<Button variant="link">{m.source_cost_add()}</Button>} title={m.source_cost_add()}>
          {(close) => (
            <NewRecurringForm close={close} defaultSourceKey={sourceKey(sourceRef)} defaultCategoryId={bankFees?.id} />
          )}
        </DialogPanel>
      </div>
      {all.isPending ? (
        <ListSkeleton rows={2} />
      ) : all.error ? (
        <p role="alert" className="text-sm text-destructive">
          {all.error.message}
        </p>
      ) : costs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.source_costs_empty()}</EmptyTitle>
            <EmptyDescription>{m.source_costs_empty_description()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className={rowsClass}>
          {costs.map((cost) => (
            <li key={cost.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <p className="flex flex-wrap items-center gap-2 text-ink">
                {cost.name}
                <Badge variant="secondary">
                  {frequencies.find((frequency) => frequency.value === cost.frequency)?.label() ?? cost.frequency}
                </Badge>
                {!cost.active && <Badge variant="outline">{m.label_inactive()}</Badge>}
              </p>
              <span className="font-medium text-ink tabular-nums">{formatMoney(cost.amount, cost.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
