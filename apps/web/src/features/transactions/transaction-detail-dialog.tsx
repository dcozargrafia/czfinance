import type * as React from 'react';
import { useRef, useState } from 'react';
import { formatDate, formatDay, isoToDay } from '#/shared/dates';
import { currentLocale, m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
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
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { ConvertToTransferDialog } from './convert-to-transfer-dialog';
import { findSource, sourceKey, useSources } from '#/features/accounts/sources';
import { convertible } from './convertible';
import { amountTone, movementLabel } from './counted-side';
import { installmentPlan, monthAndYear } from './installment-plan';
import { TransactionForm } from './new-transaction-dialog';
import { sourceLabel } from '#/shared/source-label';
import { useDeleteTransaction, type Transaction } from './transactions-api';

/**
 * One movement in full, opened from its row. Edit swaps the details for the prefilled form in the
 * same sheet; delete asks first. The fee and FX entries of a transfer only show their details.
 * `onSelect`, in a list where rows can be picked, starts picking from this one.
 */
export function TransactionDetailDialog({
  transaction,
  trigger,
  onSelect,
}: {
  transaction: Transaction;
  trigger: React.ReactNode;
  onSelect?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const isSelecting = useRef(false);
  const title = transaction.title || transaction.category.name;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setEditing(false);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto"
        // The first button is Delete, and an Enter pressed on the row would reach it: the sheet itself takes the focus.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        // Only once the sheet has gone: it would take the focus back to its trigger, which goes with the mode.
        onCloseAutoFocus={(event) => {
          if (!isSelecting.current) return;
          isSelecting.current = false;
          event.preventDefault();
          onSelect?.();
        }}
      >
        <DialogHeader>
          {/* A bank text with no spaces breaks too, instead of widening the sheet. */}
          <DialogTitle className="wrap-anywhere">{editing ? m.transactions_edit() : title}</DialogTitle>
          {!editing && <DialogDescription className="sr-only">{formatDate(transaction.occurredAt)}</DialogDescription>}
        </DialogHeader>
        {editing ? (
          <TransactionForm transaction={transaction} close={() => setOpen(false)} />
        ) : (
          <TransactionDetails
            transaction={transaction}
            onEdit={() => setEditing(true)}
            onDeleted={() => setOpen(false)}
            onSelect={
              onSelect &&
              (() => {
                isSelecting.current = true;
                setOpen(false);
              })
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function TransactionDetails({
  transaction,
  onEdit,
  onDeleted,
  onSelect,
}: {
  transaction: Transaction;
  onEdit: () => void;
  onDeleted: () => void;
  onSelect?: () => void;
}) {
  const { sources } = useSources();
  const closed = findSource(sources, sourceKey(transaction.source))?.closed ?? false;
  const details: [string, React.ReactNode][] = [
    [m.label_date(), <time dateTime={transaction.occurredAt}>{formatDate(transaction.occurredAt)}</time>],
    [m.label_source(), sourceLabel(transaction.source)],
    [m.label_category(), transaction.category.name],
  ];
  const select = onSelect && (
    <Button variant="ghost" onClick={onSelect}>
      {m.transactions_select()}
    </Button>
  );
  const foreign = transaction.primaryAmount !== null && transaction.primaryCurrency !== null;
  if (transaction.installmentMonths) {
    details.push([m.transaction_installments_label(), installmentText(transaction, transaction.installmentMonths)]);
  }
  if (transaction.description) details.push([m.label_description(), transaction.description]);
  if (transaction.statementFullText) details.push([m.label_bank_text(), transaction.statementFullText]);

  return (
    <div className="grid gap-6">
      {/* Like the row: a foreign charge leads with its value in the card's currency, the charge below. */}
      <p className="grid gap-1">
        <span className={`type-title font-medium tabular-nums ${amountTone(transaction)}`}>
          <span className="sr-only">{movementLabel(transaction)}: </span>
          {foreign
            ? formatSignedAmount(transaction.type, transaction.primaryAmount!, transaction.primaryCurrency!)
            : formatSignedAmount(transaction.type, transaction.amount, transaction.currency)}
          {transaction.excluded && <span className="sr-only"> {m.transactions_excluded_sr()}</span>}
        </span>
        <span className="flex flex-wrap gap-2 empty:hidden">
          {transaction.refund && (
            <Badge aria-hidden variant="outline">
              {m.transactions_refund_badge()}
            </Badge>
          )}
          {transaction.excluded && <Badge variant="outline">{m.transactions_excluded_badge()}</Badge>}
        </span>
        {foreign && (
          <span className="label-mono text-muted-foreground tabular-nums">
            {formatMoney(transaction.amount, transaction.currency)}
          </span>
        )}
      </p>
      <dl className="divide-y divide-line border-y border-line">
        {details.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-baseline gap-4 py-3">
            <dt className="label-mono text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {transaction.recurringExpenseId && (
        <p className="text-sm text-muted-foreground">{m.transactions_from_recurring()}</p>
      )}
      {closed && !transaction.transferId && (
        <p className="text-sm text-muted-foreground">{m.transactions_closed_source()}</p>
      )}
      {transaction.transferId ? (
        <>
          <p className="text-sm text-muted-foreground">{m.transactions_from_transfer()}</p>
          {select && <div className="flex justify-end">{select}</div>}
        </>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          {select}
          {!closed && <DeleteTransactionButton transaction={transaction} onDeleted={onDeleted} />}
          {!closed && convertible(transaction) && (
            <ConvertToTransferDialog
              transaction={transaction}
              // The movement is deleted by the conversion, so the sheet closes as it does after a delete.
              onConverted={onDeleted}
              trigger={<Button variant="outline">{m.transactions_convert()}</Button>}
            />
          )}
          <Button onClick={onEdit}>{m.action_edit()}</Button>
        </div>
      )}
    </div>
  );
}

/** In how many months a purchase is spread, which ones, and what each takes, in the currency the spending counts it in. */
function installmentText(transaction: Transaction, months: number) {
  const locale = currentLocale();
  const currency = transaction.primaryCurrency ?? transaction.currency;
  const plan = installmentPlan(
    transaction.primaryAmount ?? transaction.amount,
    months,
    isoToDay(transaction.occurredAt),
  );
  const first = formatMoney(plan.first, currency);
  const span = m.transaction_installments_span({
    months,
    from: monthAndYear(plan.firstMonth, locale),
    to: monthAndYear(plan.lastMonth, locale),
  });
  const each =
    plan.first === plan.later
      ? m.transaction_installments_each({ amount: first })
      : m.transaction_installments_uneven({ first, later: formatMoney(plan.later, currency) });
  return `${span} ${each}`;
}

/** What deleting the movement does beyond the ledger: to its recurring expense, and to the bank's charge. */
function deleteHint({ recurringExpenseId, reopensDueOn, bankCharge }: Transaction) {
  const hints = [m.transactions_delete_hint()];
  if (reopensDueOn) hints.push(m.delete_reopens_due({ date: formatDay(reopensDueOn) }));
  else if (recurringExpenseId) hints.push(m.delete_keeps_due());
  if (bankCharge === 'inbox') hints.push(m.transactions_delete_to_inbox());
  if (bankCharge === 'lost') hints.push(m.transactions_delete_bank_gone());
  return hints.join(' ');
}

/** Movements are the record: deleting one is for a mistake, so it asks first. */
function DeleteTransactionButton({ transaction, onDeleted }: { transaction: Transaction; onDeleted: () => void }) {
  const remove = useDeleteTransaction();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost">{m.action_delete()}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.transactions_delete_title()}</AlertDialogTitle>
          <AlertDialogDescription>{deleteHint(transaction)}</AlertDialogDescription>
        </AlertDialogHeader>
        <FieldError>{remove.error?.message}</FieldError>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              // Keep the dialog open while the request runs, and let its error show inside it.
              event.preventDefault();
              remove.mutate(transaction.id, {
                onSuccess: () => {
                  onDeleted();
                  toast.success(m.toast_transaction_deleted());
                },
              });
            }}
          >
            {remove.isPending && <Spinner data-icon="inline-start" />}
            {m.action_delete()}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
