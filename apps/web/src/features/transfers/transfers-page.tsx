import type { ReactNode } from 'react';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatDate, formatDay } from '#/shared/dates';
import { formatMoney } from '#/shared/money';
import { ListMore } from '#/shared/ui/list-more';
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
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { toast } from 'sonner';
import { sourceKey, useSources } from '#/features/accounts/sources';
import { EditTransferDialog } from './edit-transfer-dialog';
import { NewTransferDialog } from './new-transfer-dialog';
import { transferSideLabel } from './transfer-side';
import {
  useDeleteTransfer,
  useMarkTransferReceived,
  useTransferPages,
  useUndoInboxTransfer,
  useUndoTransferConversion,
  type Transfer,
} from './transfers-api';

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

/** The type tag and the in-transit tag. Beside the headlines on a wide row, on the metadata line on a narrow one. */
function TransferBadges({ transfer }: { transfer: Transfer }) {
  return (
    <>
      <Badge variant="secondary">{typeLabels[transfer.type]()}</Badge>
      {!transfer.receivedAt && <Badge>{m.label_in_transit()}</Badge>}
    </>
  );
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

/** Undo asks nothing, except when a bank of an inbox transfer is gone and half of it would not come back (#220). */
function UndoButton({ transfer, disabled, onUndo }: { transfer: Transfer; disabled: boolean; onUndo: () => void }) {
  const losesCharge = transfer.fromInbox && transfer.bankCharges.lost > 0;
  const button = (
    <Button variant="outline" size="sm" disabled={disabled} onClick={losesCharge ? undefined : onUndo}>
      {m.transfers_undo()}
    </Button>
  );
  return losesCharge ? (
    <ConfirmDialog title={m.transfers_undo()} description={deleteHint(transfer)} onConfirm={onUndo} trigger={button} />
  ) : (
    button
  );
}

export function TransfersPage() {
  const transfers = useTransferPages({ limit: 100 });
  const markReceived = useMarkTransferReceived();
  const undoConversion = useUndoTransferConversion();
  const undoInbox = useUndoInboxTransfer();
  const remove = useDeleteTransfer();
  const { sources } = useSources();
  const closedKeys = new Set(sources.filter((source) => source.closed).map((source) => source.key));

  /**
   * Undo depends on where the transfer came from: a converted one puts its movements back in the
   * table, and one booked from the inbox puts its rows back to waiting there (S5).
   */
  const undo = (transfer: Transfer) => {
    if (transfer.converted) {
      undoConversion.mutate(transfer.id, {
        onSuccess: (undone) => toast.success(conversionUndoneMessage(undone)),
      });
    } else {
      undoInbox.mutate(transfer.id, { onSuccess: () => toast.success(m.toast_transfer_inbox_undone()) });
    }
  };

  return (
    <Sections>
      <PageHeader
        title={m.transfers_title()}
        actions={<NewTransferDialog trigger={<Button variant="outline">{m.transfers_new()}</Button>} />}
      />

      <Section label={m.transfers_all()}>
        {isLoading(transfers) ? (
          <ListSkeleton rows={5} />
        ) : transfers.data === undefined ? (
          <LoadError queries={[transfers]} />
        ) : transfers.data.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.transfers_empty()}</EmptyTitle>
              <EmptyDescription>{m.transfers_empty_description()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-8">
            <ul className={rowsClass}>
              {transfers.data.map((transfer) => {
                const from = transferSideLabel(transfer.from);
                const to = transferSideLabel(transfer.to);
                // One closed side is enough to keep the transfer: only its note still changes.
                const closed = closedKeys.has(sourceKey(transfer.from)) || closedKeys.has(sourceKey(transfer.to));
                return (
                  <li key={transfer.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-2 py-4">
                    {/* Line 1: the bank on each side, the tags and the amount. */}
                    <div className="flex min-w-0 basis-full flex-wrap items-baseline gap-x-3 gap-y-1 sm:basis-0 sm:flex-1">
                      <span className="break-words font-medium text-ink">{from.headline}</span>
                      <span aria-hidden className="text-faint">
                        →
                      </span>
                      <span className="sr-only">{` ${m.label_to()} `}</span>
                      <span className="break-words font-medium text-ink">{to.headline}</span>
                      <span className="hidden flex-wrap items-center gap-2 sm:flex">
                        <TransferBadges transfer={transfer} />
                      </span>
                    </div>
                    <div className="ml-auto shrink-0">
                      <p className="text-right tabular-nums">
                        <span className="block font-medium text-ink">
                          {formatMoney(transfer.sentAmount, transfer.sentCurrency)}
                        </span>
                        {transfer.receivedCurrency !== transfer.sentCurrency && (
                          <span className="label-mono block text-muted-foreground">
                            {formatMoney(transfer.receivedAmount, transfer.receivedCurrency)}
                          </span>
                        )}
                      </p>
                    </div>
                    {/* The actions: on a phone they take the last line and wrap, so none leaves the screen. */}
                    <div className="order-last -mr-3 flex basis-[calc(100%+0.75rem)] flex-wrap items-center justify-end gap-y-2 sm:order-none sm:basis-auto">
                      {!transfer.receivedAt && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={markReceived.isPending}
                          onClick={() => markReceived.mutate(transfer.id)}
                        >
                          {m.transfers_mark_received()}
                        </Button>
                      )}
                      {/* Undo puts back what the transfer absorbed: its movements, or its inbox rows (S5). */}
                      {!closed && (transfer.converted || transfer.fromInbox) && (
                        <UndoButton
                          transfer={transfer}
                          disabled={undoConversion.isPending || undoInbox.isPending}
                          onUndo={() => undo(transfer)}
                        />
                      )}
                      <EditTransferDialog transfer={transfer} />
                      {/* An inbox transfer has no movements to hand back, so Delete would lose its rows (S5). */}
                      {!closed && !transfer.fromInbox && (
                        <ConfirmDialog
                          title={m.action_delete()}
                          description={deleteHint(transfer)}
                          onConfirm={() =>
                            remove.mutate(transfer.id, { onSuccess: () => toast.success(m.transfers_deleted()) })
                          }
                          trigger={
                            <Button variant="ghost" size="sm" disabled={remove.isPending}>
                              {m.action_delete()}
                            </Button>
                          }
                        />
                      )}
                    </div>
                    {/* Line 2: the account behind each side. */}
                    {(from.detail || to.detail) && (
                      <p className="label-mono basis-full text-muted-foreground">
                        {from.detail}
                        {from.detail && to.detail && (
                          <>
                            <span aria-hidden className="mx-2 text-faint">
                              →
                            </span>
                            <span className="sr-only">{` ${m.label_to()} `}</span>
                          </>
                        )}
                        {to.detail}
                      </p>
                    )}
                    {/* Line 3: the date and the notes. */}
                    <p className="label-mono basis-full text-muted-foreground">
                      <time dateTime={transfer.sentAt}>{formatDate(transfer.sentAt)}</time>
                      {transfer.fee !== null &&
                        ` / ${m.transfers_fee_note({ amount: formatMoney(transfer.fee, transfer.sentCurrency) })}`}
                      {transfer.fxDifference !== null &&
                        ` / ${m.transfers_fx_note({ amount: formatMoney(transfer.fxDifference, transfer.sentCurrency) })}`}
                      {transfer.note && ` / ${transfer.note}`}
                      <span className="sm:hidden"> / </span>
                      <span className="inline-flex flex-wrap items-center gap-2 align-middle sm:hidden">
                        <TransferBadges transfer={transfer} />
                      </span>
                    </p>
                  </li>
                );
              })}
            </ul>
            <ListMore query={transfers} shown={transfers.data.length} />
          </div>
        )}
      </Section>
    </Sections>
  );
}
