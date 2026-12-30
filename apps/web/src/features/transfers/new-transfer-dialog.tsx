import { useState } from 'react';
import {
  cashAndProducts,
  findSource,
  sourceKey,
  transferDestinations,
  useOpenSources,
  type SourceRef,
} from '#/features/accounts/sources';
import { SourceSelect } from '#/features/accounts/source-select';
import { useSettings } from '#/features/settings/settings-api';
import { isoToDay, movementDayToIso, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Checkbox } from '@dqfinance/ui/checkbox';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { arrivedApart, transferPatch } from './transfer-patch';
import { withSettled } from '#/features/transactions/settled-recurring';
import { useCreateTransfer, useUpdateTransfer, type Transfer } from './transfers-api';

/** What a debt still asks for, in its own currency. */
type Owed = { amount: number; currency: string };

const sideKey = (ref: SourceRef | undefined) => (ref ? sourceKey(ref) : '');

/** Records a transfer, or corrects the one in `transfer`. */
export function TransferForm({
  close,
  transfer: openedOn,
  defaultFrom,
  defaultTo,
  owed: owedOnOpen,
}: {
  close: () => void;
  transfer?: Transfer;
  defaultFrom?: SourceRef;
  defaultTo?: SourceRef;
  owed?: Owed;
}) {
  const { sources } = useOpenSources(openedOn ? [sideKey(openedOn.from), sideKey(openedOn.to)] : []);
  const settings = useSettings();
  const create = useCreateTransfer();
  const update = useUpdateTransfer();
  const save = openedOn ? update : create;
  // The list can refresh behind the open form; what the user changed is measured from what they saw.
  const [transfer] = useState(openedOn);
  const [owed] = useState(owedOnOpen);
  const [fromKey, setFromKey] = useState(sideKey(transfer?.from ?? defaultFrom));
  const [toKey, setToKey] = useState(sideKey(transfer?.to ?? defaultTo));
  const [debtCurrency, setDebtCurrency] = useState(transfer?.to.type === 'card' ? transfer.receivedCurrency : '');

  const from = findSource(sources, fromKey);
  const to = findSource(sources, toKey);
  // With either side closed the money stays as it is, and only the note changes.
  const locked = Boolean(transfer && (from?.closed || to?.closed));
  const sameSource = Boolean(from && to && from.key === to.key);
  const receivedCurrency = to?.cardKind === 'credit' ? debtCurrency || to.currency : (to?.currency ?? '');
  const needsReceivedAmount = Boolean(from && to && receivedCurrency && receivedCurrency !== from.currency);
  // An edit into another currency empties the figures: the old ones mean something else there.
  const sentCurrency = from?.currency ?? transfer?.sentCurrency;
  const keepsSent = transfer !== undefined && sentCurrency === transfer.sentCurrency;
  const keepsReceived = transfer !== undefined && receivedCurrency === transfer.receivedCurrency;
  // The debt is proposed only for the source that has it and in its currency: as what arrives when the
  // money leaves in another one, and not at all once the destination or the debt's currency changes.
  const proposed = owed && toKey === sideKey(defaultTo) && receivedCurrency === owed.currency ? owed.amount : undefined;
  const proposedSent = needsReceivedAmount ? undefined : proposed;
  const amountCurrency = from?.currency ?? (proposedSent === undefined ? undefined : receivedCurrency);
  // One that arrived on its own day cannot leave after it.
  const arrival = transfer && arrivedApart(transfer);
  const lastDay = arrival ? isoToDay(arrival) : today();
  // A currency removed from the settings since still names the debt this transfer paid.
  const debtCurrencies = [...new Set([...(settings.data?.currencies ?? []), receivedCurrency])];

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!from || !to || sameSource) return;
    const form = new FormData(event.currentTarget);
    const note = String(form.get('note')).trim();
    const received = String(form.get('receivedAmount'));
    const fee = String(form.get('fee'));
    const values = {
      from: from.ref as { type: 'product' | 'cash_wallet'; id: string },
      to: to.ref,
      amount: Number(form.get('amount')),
      receivedAmount: needsReceivedAmount ? Number(received) : undefined,
      debtCurrency: to.cardKind === 'credit' ? receivedCurrency : undefined,
      inTransit: form.get('inTransit') === 'on',
    };
    const day = String(form.get('date'));
    if (transfer) {
      // The locked fields are off, so the form holds no value for them.
      const json = locked
        ? { note: note || null }
        : transferPatch(transfer, { ...values, fee: Number(fee) || null, note: note || null, day });
      update.mutate(
        { id: transfer.id, json },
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
      {
        ...values,
        fee: fee ? Number(fee) : undefined,
        note: note || undefined,
        sentAt: movementDayToIso(day),
      },
      {
        onSuccess: ({ settledRecurring }) => {
          close();
          toast.success(withSettled(m.toast_transfer_created(), settledRecurring));
        },
      },
    );
  }

  if (sources.length < 2) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">{m.transactions_no_sources()}</p>
        <div className="flex justify-end">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_close()}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <SourceSelect
          id="transfer-from"
          label={m.label_from()}
          hint={locked ? undefined : m.transfers_from_hint()}
          disabled={locked}
          options={cashAndProducts(sources)}
          value={fromKey}
          onChange={setFromKey}
        />
        <SourceSelect
          id="transfer-to"
          label={m.label_to()}
          hint={locked ? m.transfers_closed_source() : m.transfers_to_hint()}
          disabled={locked}
          options={transferDestinations(sources)}
          value={toKey}
          onChange={setToKey}
        />
        {sameSource && <FieldError>{m.transfers_same_source()}</FieldError>}

        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="transfer-amount">
              {amountCurrency ? `${m.label_amount()} (${amountCurrency})` : m.label_amount()}
            </FieldLabel>
            <Input
              key={transfer ? sentCurrency : proposedSent}
              id="transfer-amount"
              name="amount"
              defaultValue={keepsSent ? transfer.sentAmount : proposedSent}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              disabled={locked}
              className="tabular-nums"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="transfer-date">{m.label_date()}</FieldLabel>
            <Input
              id="transfer-date"
              name="date"
              type="date"
              defaultValue={transfer ? isoToDay(transfer.sentAt) : today()}
              max={lastDay}
              required
              disabled={locked}
            />
          </Field>
        </div>

        {to?.cardKind === 'credit' && (
          <Field>
            <FieldLabel htmlFor="transfer-debt-currency">{m.label_debt_currency()}</FieldLabel>
            <Select value={receivedCurrency} onValueChange={setDebtCurrency} disabled={locked}>
              <SelectTrigger id="transfer-debt-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {debtCurrencies.map((code) => (
                  <SelectItem key={code} value={code}>
                    {code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>{m.transfers_debt_currency_hint()}</FieldDescription>
          </Field>
        )}

        {needsReceivedAmount && (
          <Field>
            <FieldLabel htmlFor="transfer-received">{`${m.label_received_amount()} (${receivedCurrency})`}</FieldLabel>
            <Input
              key={transfer ? receivedCurrency : proposed}
              id="transfer-received"
              name="receivedAmount"
              defaultValue={keepsReceived ? transfer.receivedAmount : proposed}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              disabled={locked}
              className="tabular-nums"
            />
            <FieldDescription>{m.transfers_received_amount_hint()}</FieldDescription>
          </Field>
        )}

        <Field>
          <FieldLabel htmlFor="transfer-fee">{`${m.label_fee()} (${m.label_optional()})`}</FieldLabel>
          <Input
            key={transfer ? sentCurrency : undefined}
            id="transfer-fee"
            name="fee"
            defaultValue={keepsSent ? (transfer.fee ?? undefined) : undefined}
            type="number"
            step="0.01"
            min="0"
            disabled={locked}
            inputMode="decimal"
            className="tabular-nums"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="transfer-note">{`${m.label_note()} (${m.label_optional()})`}</FieldLabel>
          <Input id="transfer-note" name="note" defaultValue={transfer?.note ?? undefined} maxLength={200} />
        </Field>

        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            name="inTransit"
            disabled={locked}
            className="mt-1"
            defaultChecked={transfer?.receivedAt === null}
          />
          <span>
            {m.transfers_in_transit()}
            <span className="block text-muted-foreground">{m.transfers_in_transit_hint()}</span>
          </span>
        </label>

        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={save.isPending || !from || !to || sameSource}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {transfer ? m.action_save() : m.transfers_submit()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

export function NewTransferDialog({
  trigger,
  defaultFrom,
  defaultTo,
  owed,
}: {
  trigger: React.ReactNode;
  /** Prefills the origin and the destination, like a pocket moving money in and out. */
  defaultFrom?: SourceRef;
  defaultTo?: SourceRef;
  /** What the destination is owed, proposed as the amount. */
  owed?: Owed;
}) {
  return (
    <DialogPanel trigger={trigger} title={m.transfers_new()}>
      {(close) => <TransferForm close={close} defaultFrom={defaultFrom} defaultTo={defaultTo} owed={owed} />}
    </DialogPanel>
  );
}
