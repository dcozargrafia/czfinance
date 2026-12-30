import { useState } from 'react';
import { SourceSelect } from '#/features/accounts/source-select';
import {
  cashAndProducts,
  findSource,
  transferDestinations,
  useOpenSources,
  withoutSource,
} from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError, FieldGroup } from '@dqfinance/ui/field';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { withSettled } from './settled-recurring';
import { useConvertToTransfer, type Transaction } from './transactions-api';

/**
 * Turns registered movements into one transfer (S1c, S1d). One movement asks for the source on the
 * other side; two movements name both sides between them, so no picker is shown.
 */
export function ConvertToTransferDialog({
  trigger,
  transaction,
  counterpart,
  onConverted,
}: {
  trigger: React.ReactNode;
  transaction: Transaction;
  /** The other movement of the pair: this is a merge, so neither side is picked by hand. */
  counterpart?: Transaction;
  /** The movement no longer exists once it converted, so the sheet that showed it closes too. */
  onConverted?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DialogPanel open={open} onOpenChange={setOpen} trigger={trigger} title={m.transactions_convert()}>
      {(close) => (
        <ConvertToTransferForm
          transaction={transaction}
          counterpart={counterpart}
          close={close}
          onConverted={onConverted}
        />
      )}
    </DialogPanel>
  );
}

function ConvertToTransferForm({
  transaction,
  counterpart,
  close,
  onConverted,
}: {
  transaction: Transaction;
  counterpart?: Transaction;
  close: () => void;
  onConverted?: () => void;
}) {
  const { sources } = useOpenSources();
  const convert = useConvertToTransfer();
  const [otherKey, setOtherKey] = useState('');
  // An expense left an account, so the picker asks where the money arrived; an income arrived at
  // this one, so it asks where the money came from. A card is never an origin (the API refuses it),
  // which is why only the destination offers credit cards.
  const arriving = transaction.type === 'expense';
  const other = findSource(sources, otherKey);
  // The movement already sits on one account, so the other side can never be that one.
  const options = withoutSource(
    arriving ? transferDestinations(sources) : cashAndProducts(sources),
    transaction.source,
  );
  const ready = counterpart ? true : Boolean(other);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    convert.mutate(
      counterpart
        ? { transactionId: transaction.id, counterpartTransactionId: counterpart.id }
        : { transactionId: transaction.id, otherSide: other!.ref },
      {
        onSuccess: ({ settledRecurring }) => {
          close();
          onConverted?.();
          toast.success(withSettled(m.toast_transfer_converted(), settledRecurring));
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        {counterpart ? (
          <p className="text-sm text-muted-foreground">{m.transactions_convert_merge_hint()}</p>
        ) : (
          <SourceSelect
            id="convert-other-side"
            label={arriving ? m.transactions_convert_to() : m.transactions_convert_from()}
            options={options}
            value={otherKey}
            onChange={setOtherKey}
          />
        )}
        <FieldError>{convert.error?.message}</FieldError>
        <p className="text-sm text-muted-foreground">{m.transactions_convert_warning()}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={convert.isPending || !ready}>
            {convert.isPending && <Spinner data-icon="inline-start" />}
            {m.transactions_convert()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
