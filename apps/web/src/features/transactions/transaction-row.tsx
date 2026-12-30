import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { SelectionTick } from '#/shared/ui/selection-actions';
import { Badge } from '@dqfinance/ui/badge';
import { TransactionDetailDialog } from './transaction-detail-dialog';
import type { Transaction } from './transactions-api';

/**
 * One movement: what and when on the left, the amount on the right. Used by every movement list.
 * The bank sits muted beside the title, so the mono line stays short:
 * category, then the account. The whole row opens the movement to see, edit or delete it.
 */
export function TransactionRow({
  transaction,
  showDate = true,
  showSource = true,
  selection,
}: {
  transaction: Transaction;
  /** Off in a list grouped by day, where the day heads the group. */
  showDate?: boolean;
  showSource?: boolean;
  /** The tick that picks the row, on the movements page for merging or marking many at once. */
  selection?: RowSelection;
}) {
  const foreign = transaction.primaryAmount !== null && transaction.primaryCurrency !== null;
  // In the list of a spent month the row leads with its part of it, so the rows add up to the month.
  const share = transaction.monthShare;
  const [amount, currency] = foreign
    ? [transaction.primaryAmount!, transaction.primaryCurrency!]
    : [transaction.amount, transaction.currency];
  const title = transaction.title || transaction.category.name;
  return (
    <li className={selection ? 'grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4' : undefined}>
      {selection && (
        <SelectionTick
          tickKey={transaction.id}
          selection={selection}
          checked={selection.ids.includes(transaction.id)}
          onChange={() => selection.toggle(transaction.id)}
          aria-label={m.transactions_merge_select({ title })}
        />
      )}
      <TransactionDetailDialog
        transaction={transaction}
        trigger={
          // Spans, not paragraphs: a button holds phrasing content only.
          <button
            type="button"
            className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4 text-left"
          >
            <span className="truncate text-ink transition-transform duration-500 group-hover:translate-x-1">
              {title}
              {showSource && transaction.source.bankName && (
                <span className="label-mono ml-2 text-muted-foreground">{transaction.source.bankName}</span>
              )}
            </span>
            <span
              className={
                transaction.excluded
                  ? 'text-right font-medium text-muted-foreground tabular-nums'
                  : transaction.type === 'income'
                    ? 'text-right font-medium text-income tabular-nums'
                    : 'text-right font-medium tabular-nums'
              }
            >
              <span className="sr-only">{transaction.type === 'income' ? m.label_income() : m.label_expense()}: </span>
              {formatSignedAmount(transaction.type, share?.amount ?? amount, currency)}
              {transaction.excluded && <span className="sr-only"> {m.transactions_excluded_sr()}</span>}
            </span>
            <span className="label-mono truncate text-muted-foreground">
              {transaction.excluded && (
                <Badge variant="outline" className="mr-2">
                  {m.transactions_excluded_badge()}
                </Badge>
              )}
              {showDate && (
                <>
                  <time dateTime={transaction.occurredAt}>{formatDate(transaction.occurredAt)}</time>
                  <span aria-hidden className="mx-2 text-faint">
                    /
                  </span>
                </>
              )}
              {transaction.category.name}
              {showSource && (
                <>
                  <span aria-hidden className="mx-2 text-faint">
                    /
                  </span>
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
          </button>
        }
      />
    </li>
  );
}
