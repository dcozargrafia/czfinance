import { useState } from 'react';
import { cashAndProducts, findSource, sourceKey, useOpenSources, withoutSource } from '#/features/accounts/sources';
import { changedFields } from '#/shared/changed-fields';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { amountInput, frequencies } from '#/shared/recurring-form';
import { NextDueField } from '#/shared/ui/next-due-field';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { SourceSelect } from '#/features/accounts/source-select';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { recurringTransferSide } from './recurring-transfer-side';
import {
  useCreateRecurringTransfer,
  useUpdateRecurringTransfer,
  type NewRecurringTransfer,
  type RecurringTransfer,
  type RecurringTransferPatch,
} from './recurring-transfers-api';

type EditedTransfer = Omit<RecurringTransferPatch, 'expectedDueOn'>;

/** What changed. Both sides and the amount travel together: a new pair of accounts can bring a new currency. */
function recurringTransferPatch(item: RecurringTransfer, values: Required<EditedTransfer>): RecurringTransferPatch {
  const { from, to, amountCents } = values;
  const patch: RecurringTransferPatch = changedFields(
    {
      name: item.name,
      amountCents: Math.round(item.amount * 100),
      from: { type: item.from.type, id: item.from.id },
      to: { type: item.to.type, id: item.to.id },
      frequency: item.frequency,
      nextDueOn: item.nextDueOn,
    },
    values,
  );
  if (patch.from || patch.to) Object.assign(patch, { from, to, amountCents });
  if (patch.nextDueOn || patch.frequency) patch.expectedDueOn = item.nextDueOn;
  return patch;
}

/**
 * Defines a transfer that repeats, or corrects the one in `transfer`. Both sides are the user's own products or cash wallets: a card is
 * never offered, because a card payment is debt and the statement already books it (S3).
 */
export function RecurringTransferForm({
  close,
  transfer: openedOn,
}: {
  close: () => void;
  transfer?: RecurringTransfer;
}) {
  const { sources } = useOpenSources(openedOn ? [sourceKey(openedOn.from), sourceKey(openedOn.to)] : []);
  const create = useCreateRecurringTransfer();
  const update = useUpdateRecurringTransfer();
  const save = openedOn ? update : create;
  // The list can refresh behind the open form; what the user changed is measured from what they saw.
  const [transfer] = useState(openedOn);
  const [fromKey, setFromKey] = useState(transfer ? sourceKey(transfer.from) : '');
  const [toKey, setToKey] = useState(transfer ? sourceKey(transfer.to) : '');

  const origin = findSource(sources, fromKey);
  // The accounts may still be loading.
  const currency = origin?.currency ?? transfer?.currency;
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
    const values = {
      name: String(form.get('name')),
      amountCents: Math.round(Number(form.get('amount')) * 100),
      from,
      to: destination,
      frequency: String(form.get('frequency')) as NewRecurringTransfer['frequency'],
    };
    if (transfer) {
      const nextDueOn = String(form.get('nextDueOn'));
      update.mutate(
        { id: transfer.id, json: recurringTransferPatch(transfer, { ...values, nextDueOn }) },
        {
          onSuccess: () => {
            close();
            toast.success(m.toast_recurring_updated());
          },
        },
      );
      return;
    }
    create.mutate(
      { ...values, currency: origin.currency, startsOn: String(form.get('startsOn')) },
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
          <Input
            id="recurring-transfer-name"
            name="name"
            defaultValue={transfer?.name}
            required
            maxLength={80}
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="recurring-transfer-amount">
              {transfer ? `${m.label_amount()} (${currency})` : m.label_amount()}
            </FieldLabel>
            {/* An edit into another currency empties the amount: the old figure means something else there. */}
            <Input
              key={transfer ? currency : undefined}
              id="recurring-transfer-amount"
              name="amount"
              defaultValue={transfer && currency === transfer.currency ? transfer.amount : undefined}
              {...amountInput}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="recurring-transfer-frequency">{m.label_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue={transfer?.frequency ?? 'monthly'}>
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
        {transfer ? (
          <NextDueField id="recurring-transfer-next-on" defaultValue={transfer.nextDueOn} />
        ) : (
          <Field>
            <FieldLabel htmlFor="recurring-transfer-starts-on">{m.recurring_starts_on()}</FieldLabel>
            <Input id="recurring-transfer-starts-on" name="startsOn" type="date" defaultValue={today()} required />
            <FieldDescription>{m.recurring_starts_on_hint()}</FieldDescription>
          </Field>
        )}
        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={save.isPending || !origin || !toKey}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {transfer ? m.action_save() : m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
