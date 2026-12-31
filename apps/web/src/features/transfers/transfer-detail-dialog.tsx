import { useState, type ReactNode } from 'react';
import { formatDate, formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dqfinance/ui/alert-dialog';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@dqfinance/ui/dialog';
import { FieldError } from '@dqfinance/ui/field';
import { toast } from 'sonner';
import { TransferForm } from './new-transfer-dialog';
import { transferActions } from './transfer-actions';
import { RouteTitle } from './route-title';
import { transferSideLabel } from './transfer-side';
import { useDeleteTransfer, useUndoInboxTransfer, useUndoTransferConversion, type Transfer } from './transfers-api';

const typeLabels: Record<Transfer['type'], () => string> = {
  own_same_bank: m.transfer_type_own_same_bank,
  own_other_bank: m.transfer_type_own_other_bank,
  withdrawal: m.transfer_type_withdrawal,
  deposit: m.transfer_type_deposit,
  cash_exchange: m.transfer_type_cash_exchange,
  card_payment: m.transfer_type_card_payment,
};

const fallbackLabels = { other_expense: m.category_other_expense, other_income: m.category_other_income };

type ConversionUndone = {
  restored: number;
  alreadyRecorded: number;
  fallbackCategories: (keyof typeof fallbackLabels)[];
};

/** A movement whose category was deleted comes back in another one, so the message says which. */
function restoredMessage({ restored, fallbackCategories }: ConversionUndone) {
  if (restored === 0) return m.toast_transfer_conversion_undone_none();
  if (fallbackCategories.length === 0) return m.toast_transfer_conversion_undone();
  return m.toast_transfer_conversion_undone_category({
    categories: fallbackCategories.map((key) => fallbackLabels[key]()).join(' / '),
  });
}

/** A bank charge recorded again since is not restored, so the message says why a movement is missing (#191). */
const conversionUndoneMessage = (undone: ConversionUndone) =>
  undone.alreadyRecorded === 0
    ? restoredMessage(undone)
    : `${restoredMessage(undone)} ${m.toast_transfer_conversion_already_recorded()}`;

/** Where the bank charges behind a transfer go: back to the inbox, or nowhere without their bank (#211, #220). */
function bankChargesHint({ inbox, lost }: Transfer['bankCharges']) {
  if (inbox && lost) return m.transfers_delete_to_inbox_one();
  if (inbox) return inbox > 1 ? m.transfers_delete_to_inbox_both() : m.transactions_delete_to_inbox();
  if (lost) return lost > 1 ? m.transfers_delete_bank_gone_both() : m.transfers_delete_bank_gone();
  return null;
}

/** What deleting the transfer does beyond the balances: to its recurring transfer, and to the bank's charges. */
function deleteHint({ recurringTransferId, reopensDueOn, bankCharges }: Transfer) {
  const hints = [m.transfers_delete_hint()];
  if (reopensDueOn) hints.push(m.delete_reopens_due({ date: formatDay(reopensDueOn) }));
  else if (recurringTransferId) hints.push(m.delete_keeps_due());
  const charges = bankChargesHint(bankCharges);
  if (charges) hints.push(charges);
  return hints.join(' ');
}

type ConfirmDialogProps = { title: string; description: string; onConfirm: () => void; trigger: ReactNode };

function ConfirmDialog({ title, description, onConfirm, trigger }: ConfirmDialogProps) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {title}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * One transfer in full, opened from its row. Edit swaps the details for the prefilled form in the same
 * sheet; delete asks first.
 */
export function TransferDetailDialog({
  transfer,
  closed,
  trigger,
}: {
  transfer: Transfer;
  /** One of its two sides is closed. */
  closed: boolean;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // Here and not in the details: closing the sheet while one runs must not lose its message.
  const undoConversion = useUndoTransferConversion();
  const undoInbox = useUndoInboxTransfer();
  const remove = useDeleteTransfer();

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setEditing(false);
      for (const mutation of [undoConversion, undoInbox, remove]) if (mutation.isError) mutation.reset();
    }
  };
  // The sheet closes first, because an open one covers the toast.
  const done = (message: string) => {
    change(false);
    toast.success(message);
  };

  /**
   * Undo depends on where the transfer came from: a converted one puts its movements back in the
   * table, and one booked from the inbox puts its rows back to waiting there (S5).
   */
  const undo = () => {
    if (transfer.converted) {
      undoConversion.mutate(transfer.id, { onSuccess: (undone) => done(conversionUndoneMessage(undone)) });
    } else {
      undoInbox.mutate(transfer.id, { onSuccess: () => done(m.toast_transfer_inbox_undone()) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto"
        // The first control is Delete, so the focus goes to the sheet itself: Enter must not reach it by accident.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="min-w-0 break-words">
            {editing ? m.transfers_edit() : <RouteTitle transfer={transfer} />}
          </DialogTitle>
          {!editing && <DialogDescription className="sr-only">{formatDate(transfer.sentAt)}</DialogDescription>}
        </DialogHeader>
        {editing ? (
          <TransferForm transfer={transfer} close={() => change(false)} />
        ) : (
          <TransferDetails
            transfer={transfer}
            closed={closed}
            pending={undoConversion.isPending || undoInbox.isPending || remove.isPending}
            error={(undoConversion.error ?? undoInbox.error ?? remove.error)?.message}
            onEdit={() => setEditing(true)}
            onUndo={undo}
            onDelete={() => remove.mutate(transfer.id, { onSuccess: () => done(m.transfers_deleted()) })}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TransferDetails({
  transfer,
  closed,
  pending,
  error,
  onEdit,
  onUndo,
  onDelete,
}: {
  transfer: Transfer;
  closed: boolean;
  pending: boolean;
  error: string | undefined;
  onEdit: () => void;
  onUndo: () => void;
  onDelete: () => void;
}) {
  const actions = transferActions(transfer, closed);
  const undoButton = (
    <Button variant="outline" disabled={pending} onClick={actions.undoAsks ? undefined : onUndo}>
      {m.transfers_undo()}
    </Button>
  );
  const details: [string, ReactNode][] = [
    [m.label_date(), <time dateTime={transfer.sentAt}>{formatDate(transfer.sentAt)}</time>],
    [m.label_from(), transferSideLabel(transfer.from)],
    [m.label_to(), transferSideLabel(transfer.to)],
    [m.label_kind(), typeLabels[transfer.type]()],
  ];
  if (transfer.fee !== null) details.push([m.label_fee(), formatMoney(transfer.fee, transfer.sentCurrency)]);
  if (transfer.fxDifference !== null) {
    details.push([m.label_fx_difference(), formatMoney(transfer.fxDifference, transfer.sentCurrency)]);
  }
  if (transfer.note) details.push([m.label_note(), transfer.note]);

  return (
    <div className="grid gap-6">
      <p className="grid gap-1">
        <span className="type-title font-medium text-ink tabular-nums">
          {formatMoney(transfer.sentAmount, transfer.sentCurrency)}
        </span>
        {transfer.receivedCurrency !== transfer.sentCurrency && (
          <span className="label-mono text-muted-foreground tabular-nums">
            {formatMoney(transfer.receivedAmount, transfer.receivedCurrency)}
          </span>
        )}
        {!transfer.receivedAt && <Badge className="mt-1">{m.label_in_transit()}</Badge>}
      </p>
      <dl className="divide-y divide-line border-y border-line">
        {details.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-baseline gap-4 py-3">
            <dt className="label-mono text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {closed && <p className="text-sm text-muted-foreground">{m.transfers_closed_source()}</p>}
      <FieldError>{error}</FieldError>
      <div className="flex flex-wrap justify-end gap-2">
        {actions.remove && (
          <ConfirmDialog
            title={m.action_delete()}
            description={deleteHint(transfer)}
            onConfirm={onDelete}
            trigger={
              <Button variant="ghost" disabled={pending}>
                {m.action_delete()}
              </Button>
            }
          />
        )}
        {actions.undo &&
          (actions.undoAsks ? (
            <ConfirmDialog
              title={m.transfers_undo()}
              description={deleteHint(transfer)}
              onConfirm={onUndo}
              trigger={undoButton}
            />
          ) : (
            undoButton
          ))}
        <Button disabled={pending} onClick={onEdit}>
          {m.action_edit()}
        </Button>
      </div>
    </div>
  );
}
