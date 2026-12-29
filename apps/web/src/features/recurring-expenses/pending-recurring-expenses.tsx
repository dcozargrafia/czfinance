import { findSource, sourceKey, useSources, type SourceOption } from '#/features/accounts/sources';
import { useDeleteTransaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { LoadError } from '#/shared/ui/load-error';
import { formatDay } from '#/shared/dates';
import { formatMoney } from '#/shared/money';
import { amountInput } from '#/shared/recurring-form';
import { undoToast } from '#/shared/undo-toast';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { rowsClass } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import {
  useConfirmRecurring,
  useSkipRecurring,
  useUndoSkipRecurring,
  type RecurringExpense,
} from './recurring-expenses-api';

export function PendingRecurringExpenses({ items }: { items: RecurringExpense[] }) {
  const { sources, queries } = useSources();
  return (
    <>
      <ul className={rowsClass}>
        {items.map((item) => (
          <PendingItem key={item.id} item={item} source={findSource(sources, sourceKey(item.source))} />
        ))}
      </ul>
      {items.some((item) => item.source.type === 'card') && <LoadError queries={queries} className="pt-5" />}
    </>
  );
}

function PendingItem({ item, source }: { item: RecurringExpense; source?: SourceOption }) {
  const { id, name, amount, currency, nextDueOn } = item;
  const confirm = useConfirmRecurring();
  const skip = useSkipRecurring();
  const undoSkip = useUndoSkipRecurring();
  const removeExpense = useDeleteTransaction();
  const cardCurrency = source?.cardKind === 'credit' && source.currency !== currency ? source.currency : undefined;
  const busy = confirm.isPending || skip.isPending;
  const canConfirm = !busy && (item.source.type !== 'card' || source);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm) return;
    const form = new FormData(event.currentTarget);
    confirm.mutate(
      {
        id,
        amount: Number(form.get('amount')),
        primaryAmount: cardCurrency ? Number(form.get('primaryAmount')) : undefined,
      },
      {
        onSuccess: ({ transaction }) =>
          undoToast(m.toast_recurring_confirmed(), async () => {
            const { reopenedOn } = await removeExpense.mutateAsync(transaction.id);
            return reopenedOn ? m.toast_recurring_undone() : m.toast_transaction_deleted();
          }),
      },
    );
  }

  const skipDue = () =>
    skip.mutate(id, {
      onSuccess: ({ skippedOn }) =>
        undoToast(m.toast_recurring_skipped({ date: formatDay(skippedOn) }), async () => {
          await undoSkip.mutateAsync({ id, dueOn: skippedOn });
          return m.toast_recurring_undone();
        }),
    });

  return (
    <li className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-1">
        <p className="text-ink sm:type-heading-sm">{name}</p>
        <p className="label-mono text-muted-foreground">
          {formatDay(nextDueOn)} / {formatMoney(amount, currency)}
        </p>
      </div>
      <form onSubmit={submit} className="flex max-w-sm flex-wrap items-end gap-2">
        <Field className="max-w-36">
          <FieldLabel htmlFor={`confirm-amount-${id}`}>
            {m.label_amount()} ({currency})
          </FieldLabel>
          <Input id={`confirm-amount-${id}`} name="amount" defaultValue={amount} {...amountInput} />
        </Field>
        {cardCurrency && (
          <Field>
            <FieldLabel htmlFor={`confirm-card-${id}`}>{m.label_primary_amount({ currency: cardCurrency })}</FieldLabel>
            <Input id={`confirm-card-${id}`} name="primaryAmount" {...amountInput} />
            <FieldDescription>{m.transactions_foreign_hint({ currency: cardCurrency })}</FieldDescription>
          </Field>
        )}
        <Button type="submit" variant="outline" disabled={!canConfirm}>
          {confirm.isPending && <Spinner data-icon="inline-start" />}
          {m.action_confirm()}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={skipDue}>
          {m.action_skip()}
        </Button>
      </form>
      <FieldError className="sm:col-span-2">{confirm.error?.message ?? skip.error?.message}</FieldError>
    </li>
  );
}
