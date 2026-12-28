import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { TransferForm } from './new-transfer-dialog';
import type { Transfer } from './transfers-api';

export function EditTransferDialog({ transfer }: { transfer: Transfer }) {
  return (
    <DialogPanel
      trigger={
        <Button variant="ghost" size="sm">
          {m.action_edit()}
        </Button>
      }
      title={m.transfers_edit()}
    >
      {(close) => <TransferForm close={close} transfer={transfer} />}
    </DialogPanel>
  );
}
