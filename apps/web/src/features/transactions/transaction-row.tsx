import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { SelectionSkip } from '#/shared/ui/selection-actions';
import { Badge } from '@dqfinance/ui/badge';
import { Checkbox } from '@dqfinance/ui/checkbox';
import { amountTone, movementLabel } from './counted-side';
import { TransactionDetailDialog } from './transaction-detail-dialog';
import type { Transaction } from './transactions-api';
import { rowControl, type SelectionMode } from './use-selection-mode';

type Shown = {
  transaction: Transaction;
  /** Off in a list grouped by day, where the day heads the group. */
  showDate?: boolean;
  showSource?: boolean;
};

const summaryClass = 'group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4 text-left';

/**
 * One movement: what and when on the left, the amount on the right. Used by every movement list.
 * The bank sits muted beside the title, so the mono line stays short:
 * category, then the account. The whole row opens the movement to see, edit or delete it, or ticks it
 * while the list is in its selection mode: one control either way.
 */
export function TransactionRow({ mode, ...shown }: Shown & { mode?: SelectionMode }) {
  const { id } = shown.transaction;
  return (
    <li className="relative">
      {mode?.active ? (
        <SelectableSummary selection={mode.selection} {...shown} />
      ) : (
        <TransactionDetailDialog
          transaction={shown.transaction}
          onSelect={mode && (() => mode.start(id))}
          trigger={
            <button type="button" className={`${summaryClass} w-full`} {...rowControl(id)}>
              <Summary {...shown} />
            </button>
          }
        />
      )}
    </li>
  );
}

/** The row as the label of its checkbox, so its text is the name and a tap anywhere ticks it. */
function SelectableSummary({ selection, ...shown }: Shown & { selection: SelectionMode['selection'] }) {
  const { id } = shown.transaction;
  return (
    <>
      <label className="flex cursor-pointer items-baseline gap-x-4 has-focus-visible:outline has-focus-visible:outline-offset-4">
        <Checkbox
          ref={selection.lastUsed === id ? selection.tickRef : undefined}
          checked={selection.ids.includes(id)}
          onChange={() => selection.toggle(id)}
          // The whole row shows the focus.
          className="focus-visible:outline-0"
          {...rowControl(id)}
        />
        <span className={`${summaryClass} min-w-0 flex-1`}>
          <Summary {...shown} />
        </span>
      </label>
      <SelectionSkip tickKey={id} selection={selection} />
    </>
  );
}

/** Spans, not paragraphs: a button and a label hold phrasing content only. */
function Summary({ transaction, showDate = true, showSource = true }: Shown) {
  const foreign = transaction.primaryAmount !== null && transaction.primaryCurrency !== null;
  // In the list of a spent month the row leads with its part of it, so the rows add up to the month.
  const share = transaction.monthShare;
  const [amount, currency] = foreign
    ? [transaction.primaryAmount!, transaction.primaryCurrency!]
    : [transaction.amount, transaction.currency];
  const title = transaction.title || transaction.category.name;
  return (
    <>
      <span className="relative truncate text-ink transition-transform duration-500 group-hover:translate-x-1">
        {title}
        {showSource && transaction.source.bankName && (
          <>
            <span className="sr-only">, </span>
            <span className="label-mono ml-2 text-muted-foreground">{transaction.source.bankName}</span>
          </>
        )}
      </span>
      <span className={`text-right font-medium tabular-nums ${amountTone(transaction)}`}>
        <span className="sr-only">{movementLabel(transaction)}: </span>
        {formatSignedAmount(transaction.type, share?.amount ?? amount, currency)}
        {transaction.excluded && <span className="sr-only"> {m.transactions_excluded_sr()}</span>}
      </span>
      {/* `relative`, so the cut line also cuts its `sr-only` commas, or they widen the page. */}
      <span className="label-mono relative truncate text-muted-foreground">
        {/* Its name already says it before the amount. */}
        {transaction.refund && (
          <Badge aria-hidden variant="outline" className="mr-2">
            {m.transactions_refund_badge()}
          </Badge>
        )}
        {transaction.excluded && (
          <Badge variant="outline" className="mr-2">
            {m.transactions_excluded_badge()}
          </Badge>
        )}
        {showDate && (
          <>
            <time dateTime={transaction.occurredAt}>{formatDate(transaction.occurredAt)}</time>
            <Slash />
          </>
        )}
        {transaction.category.name}
        {showSource && (
          <>
            <Slash />
            {transaction.source.name}
          </>
        )}
      </span>
      {foreign && (
        <span className="label-mono text-right text-muted-foreground tabular-nums">
          {formatMoney(transaction.amount, transaction.currency)}
        </span>
      )}
      {share && transaction.installmentMonths && (
        <span className="col-span-2 text-sm text-muted-foreground tabular-nums">
          {m.transactions_month_share({
            number: share.installment,
            months: transaction.installmentMonths,
            amount: formatMoney(amount, currency),
          })}
        </span>
      )}
    </>
  );
}

/** Between two facts of the row. It is read as a comma, or the row's name would run them together. */
function Slash() {
  return (
    <>
      <span aria-hidden className="mx-2 text-faint">
        /
      </span>
      <span className="sr-only">, </span>
    </>
  );
}
