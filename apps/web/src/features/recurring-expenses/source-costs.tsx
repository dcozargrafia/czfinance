import { sourceKey, type SourceRef } from '#/features/accounts/sources';
import { useCategories } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { frequencies } from '#/shared/recurring-form';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { EditRecurringDialog } from './edit-recurring-dialog';
import { useRecurringExpenses } from './recurring-expenses-api';
import { RecurringExpenseForm } from './new-recurring-form';

/**
 * The costs of one source, for its detail page: the recurring expenses paid with it, and the same
 * new-recurring form prefilled with the source and the system bank-fees category. The heading is
 * only drawn when it shares a section with the yield figures, so it never repeats the section label.
 */
export function SourceCosts({
  sourceRef,
  heading = true,
  closed = false,
}: {
  sourceRef: SourceRef;
  heading?: boolean;
  /** A closed source shows the costs it had and takes no other. */
  closed?: boolean;
}) {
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
        {!closed && (
          <DialogPanel trigger={<Button variant="link">{m.source_cost_add()}</Button>} title={m.source_cost_add()}>
            {(close) => (
              <RecurringExpenseForm
                close={close}
                defaultSourceKey={sourceKey(sourceRef)}
                defaultCategoryId={bankFees?.id}
              />
            )}
          </DialogPanel>
        )}
      </div>
      <LoadError queries={[all]} className="not-last:mb-0" />
      {isLoading(all) ? (
        <ListSkeleton rows={2} />
      ) : all.data === undefined ? null : costs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.source_costs_empty()}</EmptyTitle>
            {!closed && <EmptyDescription>{m.source_costs_empty_description()}</EmptyDescription>}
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
                {!cost.active && <Status kind="off">{m.label_inactive()}</Status>}
              </p>
              <div className="-mr-3 ml-auto flex items-center gap-1">
                <span className="font-medium text-ink tabular-nums">{formatMoney(cost.amount, cost.currency)}</span>
                {!closed && <EditRecurringDialog expense={cost} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
