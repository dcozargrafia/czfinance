import { findSource, sourceKey, useSources, type SourceOption } from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { formatDay } from '#/shared/dates';
import { formatMoney } from '#/shared/money';
import { amountInput } from '#/shared/recurring-form';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { rowsClass } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { useConfirmRecurring, useSkipRecurring, type RecurringExpense } from './recurring-expenses-api';

export function PendingRecurringExpenses({ items }: { items: RecurringExpense[] }) {
  const { sources, error } = useSources();
  return (
    <>
      <ul className={rowsClass}>
        {items.map((item) => (
          <PendingItem key={item.id} item={item} source={findSource(sources, sourceKey(item.source))} />
        ))}
      </ul>
      {items.some((item) => item.source.type === 'card') && <FieldError>{error?.message}</FieldError>}
    </>
  );
}

function PendingItem({ item, source }: { item: RecurringExpense; source?: SourceOption }) {
  const { id, name, amount, currency, nextDueOn } = item;
  const confirm = useConfirmRecurring();
  const skip = useSkipRecurring();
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
      { onSuccess: () => toast.success(m.toast_recurring_confirmed()) },
    );
  }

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
        <Button type="button" variant="ghost" disabled={busy} onClick={() => skip.mutate(id)}>
          {m.action_skip()}
        </Button>
      </form>
      <FieldError className="sm:col-span-2">{confirm.error?.message ?? skip.error?.message}</FieldError>
    </li>
  );
}
