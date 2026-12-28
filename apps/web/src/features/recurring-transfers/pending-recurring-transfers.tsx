import { m } from '#/shared/i18n';
import { formatDay } from '#/shared/dates';
import { formatMoney } from '#/shared/money';
import { amountInput } from '#/shared/recurring-form';
import { undoToast } from '#/shared/undo-toast';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldError, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { rowsClass } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import {
  useConfirmRecurringTransfer,
  useSkipRecurringTransfer,
  useUndoRecurringTransferConfirm,
  useUndoSkipRecurringTransfer,
  type RecurringTransfer,
} from './recurring-transfers-api';

/** The due transfers that wait for the user: confirm one with the amount it really moved, or skip it. */
export function PendingRecurringTransfers({ items }: { items: RecurringTransfer[] }) {
  return (
    <ul className={rowsClass}>
      {items.map((item) => (
        <PendingItem key={item.id} item={item} />
      ))}
    </ul>
  );
}

function PendingItem({ item }: { item: RecurringTransfer }) {
  const { id, name, amount, currency, from, to, nextDueOn } = item;
  const confirm = useConfirmRecurringTransfer();
  const skip = useSkipRecurringTransfer();
  const undoSkip = useUndoSkipRecurringTransfer();
  const undoConfirm = useUndoRecurringTransferConfirm();
  const busy = confirm.isPending || skip.isPending;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    confirm.mutate(
      { id, amount: Number(form.get('amount')) },
      {
        onSuccess: ({ transferId }) =>
          undoToast(m.toast_recurring_transfer_confirmed(), async () => {
            const { reopenedOn } = await undoConfirm.mutateAsync(transferId);
            return reopenedOn ? m.toast_recurring_undone() : m.transfers_deleted();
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
          {formatDay(nextDueOn)} / {from.name} → {to.name} / {formatMoney(amount, currency)}
        </p>
      </div>
      <form onSubmit={submit} className="flex max-w-sm flex-wrap items-end gap-2">
        <Field className="max-w-36">
          <FieldLabel htmlFor={`confirm-transfer-amount-${id}`}>
            {m.label_amount()} ({currency})
          </FieldLabel>
          <Input id={`confirm-transfer-amount-${id}`} name="amount" defaultValue={amount} {...amountInput} />
        </Field>
        <Button type="submit" variant="outline" disabled={busy}>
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
