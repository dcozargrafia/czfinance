import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCategorySpending, useSpendingHistory } from '#/features/spending/spending-api';
import { useTransactionSummary } from '#/features/transactions/transactions-api';
import { currentLocale, m } from '#/shared/i18n';
import { isMissing } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { isSettled, reached } from './partial';
import { PeriodChange, PeriodFigures } from './period-totals';
import { countsInstallments, monthTotals, totalsIn } from './totals';

/** A calendar month `offset` months from `month` (0 = the same one, -1 = the one before), YYYY-MM. */
export function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const shifted = new Date(Date.UTC(year, monthNumber - 1 + offset, 12));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** A whole calendar month as the summary takes it: the first day up to the next month's first. */
export function monthFilters(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const next = new Date(Date.UTC(year, monthNumber, 12));
  return {
    from: `${month}-01`,
    to: `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`,
  };
}

// Intl formatters are expensive to build and the month label renders on every navigation.
const monthFormats = new Map<string, Intl.DateTimeFormat>();
function monthFormat(locale: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale}/${options.month}/${options.year ?? ''}`;
  let format = monthFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    monthFormats.set(key, format);
  }
  return format;
}

export const monthLabel = (month: string) =>
  monthFormat(currentLocale(), { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T12:00`));

const shortMonthLabel = (month: string) =>
  monthFormat(currentLocale(), { month: 'short' }).format(new Date(`${month}-01T12:00`));

/** How far back the usual month looks: as far as `/spending` can, so a link there shows the same average. */
export const USUAL_MONTHS = 12;

/** What the month spent in each currency but the primary one, a line each: they are never summed. */
function OtherCurrencies({
  blocks,
  usual,
  isStale,
}: {
  blocks: { currency: string; total: number }[];
  usual: (currency: string) => string | undefined;
  isStale: boolean;
}) {
  if (blocks.length === 0) return null;
  return (
    <ul
      aria-label={m.overview_spent_other_currencies()}
      className={`grid gap-2 transition-opacity ${isStale ? 'opacity-50' : ''}`}
    >
      {blocks.map((block) => (
        <li
          key={block.currency}
          className="label-mono flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground tabular-nums"
        >
          <span className="text-ink">
            {m.overview_spent()} {formatMoney(block.total, block.currency)}
          </span>
          <span className="empty:hidden">{usual(block.currency)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The month's spent, received and net. Spent comes from the spending read, not from the movements:
 * an installment weighs only its month's share, as on `/spending` and in the average beside it.
 * The unfinished month shows the usual one instead of the change against a complete month.
 */
function MonthTotals({ month, currentMonth, currency }: { month: string; currentMonth: string; currency: string }) {
  const isCurrent = month === currentMonth;
  const previous = shiftMonth(month, -1);
  const summary = useTransactionSummary(monthFilters(month));
  const before = useTransactionSummary(monthFilters(previous));
  const spending = useCategorySpending(isCurrent ? undefined : month);
  // Its own read, not `previousTotal`: the API leaves out a currency that spent nothing in the month
  // asked for, and with it what the month before spent.
  const spendingBefore = useCategorySpending(previous);
  const history = useSpendingHistory(USUAL_MONTHS);

  const failure = <LoadError queries={[summary, spending]} className="not-last:mb-0" />;
  if (isMissing(summary) || isMissing(spending)) return failure;

  const blocks = spending.data?.currencies ?? [];
  const spentIn = (query: typeof spending) =>
    query.data?.currencies.find((entry) => entry.currency === currency)?.total ?? 0;
  const totals = monthTotals(totalsIn(summary.data ?? [], currency).income, spentIn(spending));
  const previousTotals = monthTotals(totalsIn(before.data ?? [], currency).income, spentIn(spendingBefore));
  const isCompared =
    isSettled(summary) &&
    isSettled(before) &&
    isSettled(spending) &&
    isSettled(spendingBefore) &&
    (reached(summary.data ?? [], currency) || totals.expense !== 0);

  const figure = (field: keyof typeof totals) => ({
    amount: totals[field],
    note: isCompared && (
      <PeriodChange
        amount={totals[field]}
        previous={previousTotals[field]}
        currency={currency}
        label={shortMonthLabel(previous)}
      />
    ),
  });
  const usual = (code: string) => {
    const average = isCurrent && history.data?.currencies.find((entry) => entry.currency === code)?.total.average;
    return typeof average === 'number' ? m.overview_usual({ amount: formatMoney(average, code) }) : undefined;
  };
  const others = blocks.filter((entry) => entry.currency !== currency && entry.total !== 0);
  // Both reads must be this month's own: one of each month would differ without any installment.
  const hasInstallments = isSettled(summary) && isSettled(spending) && countsInstallments(summary.data ?? [], blocks);
  const isStale = summary.isPlaceholderData || spending.isPlaceholderData;

  return (
    <>
      {failure}
      <PeriodFigures
        currency={currency}
        expense={isCurrent ? { amount: totals.expense, note: usual(currency) } : figure('expense')}
        income={figure('income')}
        net={figure('net')}
        pending={summary.isPending || spending.isPending}
        stale={isStale}
      />
      <OtherCurrencies blocks={others} usual={usual} isStale={isStale} />
      {hasInstallments && <p className="text-sm text-muted-foreground">{m.overview_installments_note()}</p>}
    </>
  );
}

/** The overview's period: one month at a time, with what was spent, received and net in it. */
export function OverviewPeriod({
  month,
  currentMonth,
  onChange,
  currency,
}: {
  month: string;
  currentMonth: string;
  onChange: (month: string) => void;
  currency: string;
}) {
  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.spending_previous_month()}
          onClick={() => onChange(shiftMonth(month, -1))}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <p aria-live="polite" className="label-mono min-w-0 text-center text-ink">
          {monthLabel(month)}
        </p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.spending_next_month()}
          disabled={month >= currentMonth}
          onClick={() => onChange(shiftMonth(month, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <MonthTotals month={month} currentMonth={currentMonth} currency={currency} />
    </div>
  );
}
