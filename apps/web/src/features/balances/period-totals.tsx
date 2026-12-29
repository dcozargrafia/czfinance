import { ChevronLeft, ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { useState } from 'react';
import { useTransactionSummary, type SummaryFilters } from '#/features/transactions/transactions-api';
import { currentLocale, m } from '#/shared/i18n';
import { isMissing } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { todayDate } from '#/shared/dates';
import { periodRange, type Period } from '#/shared/periods';
import { Button } from '@dqfinance/ui/button';
import { rowsClass } from '@dqfinance/ui/page';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { isSettled, partial, reached } from './partial';
import { totalsIn } from './totals';

/** One total of the period; `note` is the small line under it. */
type Figure = { amount: number; note?: React.ReactNode };

/** The change of a total against the previous period; nothing when it did not move. */
export function PeriodChange({
  amount,
  previous,
  currency,
  label,
}: {
  amount: number;
  previous: number;
  currency: string;
  label: string;
}) {
  const change = partial(amount, previous);
  if (!change) return null;
  return (
    <>
      {/* The arrow is decoration: the sign in front of the amount already says which way it went. */}
      <span aria-hidden>{change.direction === 'up' ? '▲' : '▼'}</span>
      {` ${change.sign}${formatMoney(change.amount, currency)} ${m.period_vs({ period: label })}`}
    </>
  );
}

/** Spent and received (and net) in one currency, drawn from figures the caller already has.
 * `stacked` keeps one figure per row: three side by side need more width than a section's 5 columns.
 * `pending` hides the amounts until they exist; `stale` dims the ones of the period left behind. */
export function PeriodFigures({
  currency,
  expense,
  income,
  net,
  stacked = false,
  pending,
  stale,
}: {
  currency: string;
  expense: Figure;
  income: Figure;
  net?: Figure;
  stacked?: boolean;
  pending: boolean;
  stale: boolean;
}) {
  const items = [
    { ...expense, label: m.overview_spent(), marker: '↓', income: false },
    { ...income, label: m.overview_received(), marker: '↑', income: true },
    ...(net ? [{ ...net, label: m.label_net(), marker: '=', income: false }] : []),
  ];

  return (
    <dl
      aria-busy={pending || stale}
      className={
        stacked
          ? rowsClass
          : `${rowsClass} sm:grid sm:divide-x sm:divide-y-0 ${net ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`
      }
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={
            stacked
              ? 'flex items-baseline justify-between gap-4 py-4'
              : 'flex items-baseline justify-between gap-4 py-4 sm:block sm:px-5 sm:py-6 sm:first:pl-0'
          }
        >
          <dt className="label-mono text-muted-foreground">
            <span aria-hidden className="mr-2 text-faint">
              {item.marker}
            </span>
            {item.label}
          </dt>
          <dd
            className={`font-medium tabular-nums ${stacked ? '' : `text-right transition-opacity sm:text-left sm:mt-3 ${net ? 'sm:type-heading-sm' : 'sm:type-heading'}`} ${item.income && item.amount > 0 ? 'text-income' : 'text-ink'} ${pending ? 'opacity-0' : stale ? 'opacity-50' : ''}`}
          >
            {formatMoney(item.amount, currency)}
            {item.note && (
              <span className="label-mono mt-1 block text-muted-foreground tabular-nums empty:hidden">{item.note}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Spent and received (and net) in one currency for the given filters. Totals come from the API.
 * `previous` is the period the figures compare against: without it, no partial is drawn. */
export function PeriodTotals({
  currency,
  filters,
  previous,
  showNet = false,
  stacked = false,
}: {
  currency: string;
  filters: SummaryFilters;
  previous?: { filters: SummaryFilters; label: string };
  showNet?: boolean;
  stacked?: boolean;
}) {
  const summary = useTransactionSummary(filters);
  // With no period to compare against the key is the current one, so react-query shares that query
  // instead of asking the API twice.
  const before = useTransactionSummary(previous?.filters ?? filters);
  const totals = totalsIn(summary.data ?? [], currency);
  const previousTotals = totalsIn(before.data ?? [], currency);
  // A partial needs both periods real: each query settled with its own data (not the previous key's
  // placeholder), and the currency still reached now (a currency only the previous period reached has
  // no line today).
  const compared =
    previous && isSettled(summary) && isSettled(before) && reached(summary.data ?? [], currency) ? previous : undefined;
  const figure = (field: 'expense' | 'income' | 'net'): Figure => ({
    amount: totals[field],
    note: compared && (
      <PeriodChange
        amount={totals[field]}
        previous={previousTotals[field]}
        currency={currency}
        label={compared.label}
      />
    ),
  });

  const failure = <LoadError queries={[summary]} />;
  if (isMissing(summary)) return failure;

  return (
    <div>
      {failure}
      <PeriodFigures
        currency={currency}
        expense={figure('expense')}
        income={figure('income')}
        net={showNet ? figure('net') : undefined}
        stacked={stacked}
        pending={summary.isPending}
        stale={summary.isPlaceholderData}
      />
    </div>
  );
}

const dayDate = (day: string) => new Date(`${day}T12:00`);

// Intl formatters are expensive to build and the period label renders on every offset change.
const formatters = new Map<string, Intl.DateTimeFormat>();
const format = (locale: string, options: Intl.DateTimeFormatOptions, date: Date) => {
  const key = `${locale}/${options.month}/${options.day ?? ''}`;
  const cached = formatters.get(key);
  if (cached) return cached.format(date);
  const formatter = new Intl.DateTimeFormat(locale, options);
  formatters.set(key, formatter);
  return formatter.format(date);
};

function periodLabel(period: Period, offset: number, range: { from: string; to: string }) {
  if (offset === 0) {
    return { week: m.period_this_week, month: m.period_this_month, year: m.period_this_year }[period]();
  }
  const locale = currentLocale();
  const from = dayDate(range.from);
  if (period === 'year') return String(from.getFullYear());
  if (period === 'month') return format(locale, { month: 'long', year: 'numeric' }, from);
  const last = dayDate(range.to);
  last.setDate(last.getDate() - 1);
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  return `${format(locale, options, from)} - ${format(locale, options, last)}`;
}

/** The previous period as a partial names it: a month is its short name ("vs nov"), being always the one
 * right before, so the long form with its year would only wrap the line. */
function comparedLabel(period: Period, offset: number, range: { from: string; to: string }) {
  if (period !== 'month') return periodLabel(period, offset, range);
  return format(currentLocale(), { month: 'short' }, dayDate(range.from));
}

/** Week / month / year with previous and next, then what was spent and received in it. */
export function CalendarPeriod({ currency, showNet = false }: { currency: string; showNet?: boolean }) {
  const [period, setPeriod] = useState<Period>('month');
  const [offset, setOffset] = useState(0);
  const today = todayDate();
  const range = periodRange(period, offset, today);
  const previousRange = periodRange(period, offset - 1, today);

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-6">
        <ToggleGroup
          type="single"
          aria-label={m.period_label()}
          value={period}
          onValueChange={(value) => {
            setPeriod(value as Period);
            setOffset(0);
          }}
        >
          <ToggleGroupItem value="week">{m.period_week()}</ToggleGroupItem>
          <ToggleGroupItem value="month">{m.period_month()}</ToggleGroupItem>
          <ToggleGroupItem value="year">{m.period_year()}</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="icon-sm" aria-label={m.period_previous()} onClick={() => setOffset(offset - 1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <p aria-live="polite" className="label-mono text-center text-ink">
            {periodLabel(period, offset, range)}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.period_next()}
            disabled={offset === 0}
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
      <PeriodTotals
        currency={currency}
        filters={range}
        previous={{ filters: previousRange, label: comparedLabel(period, offset - 1, previousRange) }}
        showNet={showNet}
      />
    </div>
  );
}
