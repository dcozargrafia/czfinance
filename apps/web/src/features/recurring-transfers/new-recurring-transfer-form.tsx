import { useState } from 'react';
import { cashAndProducts, findSource, useSources, withoutSource } from '#/features/accounts/sources';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { amountInput, frequencies } from '#/shared/recurring-form';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { SourceSelect } from '#/features/accounts/source-select';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { recurringTransferSide } from './recurring-transfer-side';
import { useCreateRecurringTransfer, type NewRecurringTransfer } from './recurring-transfers-api';

/**
 * Defines a transfer that repeats. Both sides are the user's own products or cash wallets: a card is
 * never offered, because a card payment is debt and the statement already books it (S3).
 */
export function NewRecurringTransferForm({ close }: { close: () => void }) {
  const { sources } = useSources();
  const create = useCreateRecurringTransfer();
  const [fromKey, setFromKey] = useState('');
  const [toKey, setToKey] = useState('');

  const origin = findSource(sources, fromKey);
  // One fixed amount in one currency, so only an account in the origin's currency can receive it.
  const destinations = withoutSource(
    cashAndProducts(sources).filter((source) => !origin || source.currency === origin.currency),
    origin?.ref ?? null,
  );

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const from = origin && recurringTransferSide(origin.ref);
    const to = findSource(sources, toKey);
    const destination = to && recurringTransferSide(to.ref);
    if (!origin || !from || !destination) return;
    const form = new FormData(event.currentTarget);
    create.mutate(
      {
        name: String(form.get('name')),
        amountCents: Math.round(Number(form.get('amount')) * 100),
        currency: origin.currency,
        from,
        to: destination,
        frequency: String(form.get('frequency')) as NewRecurringTransfer['frequency'],
        startsOn: String(form.get('startsOn')),
      },
      {
        onSuccess: () => {
          close();
          toast.success(m.toast_recurring_transfer_created());
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="recurring-transfer-name">{m.label_name()}</FieldLabel>
          <Input id="recurring-transfer-name" name="name" required maxLength={80} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="recurring-transfer-amount">{m.label_amount()}</FieldLabel>
            <Input id="recurring-transfer-amount" name="amount" {...amountInput} />
          </Field>
          <Field>
            <FieldLabel htmlFor="recurring-transfer-frequency">{m.label_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue="monthly">
              <SelectTrigger id="recurring-transfer-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {frequencies.map((frequency) => (
                  <SelectItem key={frequency.value} value={frequency.value}>
                    {frequency.label()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <SourceSelect
          id="recurring-transfer-from"
          label={m.label_from()}
          options={cashAndProducts(sources)}
          value={fromKey}
          onChange={(key) => {
            setFromKey(key);
            setToKey('');
          }}
        />
        <SourceSelect
          id="recurring-transfer-to"
          label={m.label_to()}
          hint={
            origin
              ? m.recurring_transfer_currency_hint({ currency: origin.currency })
              : m.recurring_transfer_destination_hint()
          }
          options={destinations}
          value={toKey}
          onChange={setToKey}
        />
        <Field>
          <FieldLabel htmlFor="recurring-transfer-starts-on">{m.recurring_starts_on()}</FieldLabel>
          <Input id="recurring-transfer-starts-on" name="startsOn" type="date" defaultValue={today()} required />
          <FieldDescription>{m.recurring_starts_on_hint()}</FieldDescription>
        </Field>
        <FieldError>{create.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={create.isPending || !origin || !toKey}>
            {create.isPending && <Spinner data-icon="inline-start" />}
            {m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
