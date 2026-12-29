import { useState } from 'react';
import { toast } from 'sonner';
import { SourceSelect } from '#/features/accounts/source-select';
import {
  cashAndProducts,
  findSource,
  transferDestinations,
  useOpenSources,
  withoutSource,
  type SourceRef,
} from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError, FieldGroup } from '@dqfinance/ui/field';
import { Spinner } from '@dqfinance/ui/spinner';
import { useAcceptTransfer, type InboxRow } from './inbox-api';

/** One waiting row becomes a transfer: the sheet asks for the side the bank did not send (S1a). */
export function ConvertRowDialog({
  row,
  ownProductId,
  trigger,
  onConverted,
}: {
  row: InboxRow;
  /** The product the row's account is mapped to: the picker never offers it as the other side. */
  ownProductId: string | null;
  trigger: React.ReactNode;
  onConverted: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DialogPanel open={open} onOpenChange={setOpen} trigger={trigger} title={m.inbox_convert()}>
      {(close) => <ConvertRowForm row={row} ownProductId={ownProductId} close={close} onConverted={onConverted} />}
    </DialogPanel>
  );
}

function ConvertRowForm({
  row,
  ownProductId,
  close,
  onConverted,
}: {
  row: InboxRow;
  ownProductId: string | null;
  close: () => void;
  onConverted: () => void;
}) {
  const { sources } = useOpenSources();
  const accept = useAcceptTransfer();
  const [otherKey, setOtherKey] = useState('');
  // An expense left this account, so the picker asks where the money arrived; an income arrived at
  // it, so it asks where the money came from. Only the first offers credit cards: a card is debt
  // taken on, never an origin, and the API refuses one on the other side.
  const leaving = row.type === 'expense';
  const other = findSource(sources, otherKey);
  // The row already sits on its account's product, so the other side can never be that one.
  const own: SourceRef | null = ownProductId ? { type: 'product', id: ownProductId } : null;
  const options = withoutSource(leaving ? transferDestinations(sources) : cashAndProducts(sources), own);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!other) return;
    accept.mutate(
      { rowId: row.id, otherSide: other.ref },
      {
        onSuccess: () => {
          close();
          onConverted();
          toast.success(m.toast_transfer_converted());
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <SourceSelect
          id="inbox-convert-other-side"
          label={leaving ? m.transactions_convert_to() : m.transactions_convert_from()}
          options={options}
          value={otherKey}
          onChange={setOtherKey}
        />
        <FieldError>{accept.error?.message}</FieldError>
        <p className="text-sm text-muted-foreground">{m.transactions_convert_warning()}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={accept.isPending || !other}>
            {accept.isPending && <Spinner data-icon="inline-start" />}
            {m.inbox_convert()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
