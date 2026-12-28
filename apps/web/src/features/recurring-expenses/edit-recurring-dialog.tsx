import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { RecurringExpenseForm } from './new-recurring-form';
import type { RecurringExpense } from './recurring-expenses-api';

/** Nothing for a stopped expense: it was converted into a transfer, and that one is edited instead. */
export function EditRecurringDialog({ expense }: { expense: RecurringExpense }) {
  if (!expense.active) return null;
  return (
    <DialogPanel
      trigger={
        <Button variant="ghost" size="sm">
          {m.action_edit()}
        </Button>
      }
      title={m.recurring_edit()}
    >
      {(close) => <RecurringExpenseForm close={close} expense={expense} />}
    </DialogPanel>
  );
}
