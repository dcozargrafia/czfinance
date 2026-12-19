import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CategoryMark } from '#/features/categories/category-mark';
import { today } from '#/shared/dates';
import { currentLocale, m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Button } from '#/shared/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '#/shared/ui/empty';
import { ListSkeleton } from '#/shared/ui/list-skeleton';
import { PageHeader, Section, Sections, rowsClass } from '#/shared/ui/page';
import { useCategorySpending, type CategorySpending } from './spending-api';
import { belowOnePercent, spendingChange, spendingShare, type SpendingChange } from './spending-change';

// Intl formatters are expensive to build and the month label renders on every navigation.
const monthFormats = new Map<string, Intl.DateTimeFormat>();
function formatMonth(locale: string, options: Intl.DateTimeFormatOptions, month: string) {
  const key = `${locale}/${options.month}/${options.year ?? ''}`;
  let format = monthFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    monthFormats.set(key, format);
  }
  return format.format(new Date(`${month}-01T12:00`));
}

const monthLabel = (month: string) => formatMonth(currentLocale(), { month: 'long', year: 'numeric' }, month);
const shortMonthLabel = (month: string) => formatMonth(currentLocale(), { month: 'short' }, month);

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const shifted = new Date(year, monthNumber - 1 + offset, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

/** The inclusive calendar month range the movements list takes (`to` is the last day of the month). */
function monthRange(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

function changeText(change: SpendingChange, period: string) {
  if (change.kind === 'new') return m.spending_change_new();
  if (change.kind === 'equal') return m.spending_change_equal({ period });
  if (change.kind === 'up') return m.spending_change_up({ percent: change.percent, period });
  return m.spending_change_down({ percent: change.percent, period });
}

type CurrencyBlock = CategorySpending['currencies'][number];
type CategoryRow = CurrencyBlock['categories'][number];

/** One category: its mark and name, amount, bar against the biggest one, share and change. */
function SpendingRow({
  row,
  currency,
  total,
  largest,
  month,
  previousMonth,
}: {
  row: CategoryRow;
  currency: string;
  total: number;
  largest: number;
  month: string;
  previousMonth: string;
}) {
  const share = spendingShare(row.amount, total);
  const change = spendingChange(row.amount, row.previousAmount);
  const width = largest > 0 ? Math.round((row.amount / largest) * 100) : 0;
  const { from, to } = monthRange(month);

  return (
    <li>
      <Link
        to="/transactions"
        search={{ type: 'expense', categoryId: row.categoryId, from, to }}
        className="group grid gap-2 py-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="flex min-w-0 items-center gap-2 text-ink">
            <CategoryMark icon={row.icon} color={row.color} />
            <span className="min-w-0 break-words transition-transform duration-500 group-hover:translate-x-1">
              {row.name}
            </span>
          </span>
          <span className="font-medium text-ink tabular-nums">
            <span className="sr-only">{m.label_expense()}: </span>
            {formatMoney(row.amount, currency)}
          </span>
        </div>
        {/* The bar is the share of the biggest category: the shape at a glance. */}
        <div aria-hidden className="h-px w-full bg-line">
          <div className="h-px bg-ink" style={{ width: `${width}%` }} />
        </div>
        <p className="label-mono flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground tabular-nums">
          <span>
            {belowOnePercent(row.amount, total) ? m.spending_share_below_one() : m.spending_share({ percent: share })}
          </span>
          <span>
            <span className="sr-only">{m.spending_change_label()}: </span>
            {changeText(change, shortMonthLabel(previousMonth))}
          </span>
        </p>
      </Link>
    </li>
  );
}

/** One currency's spending: its total and change, then each category largest first. */
function CurrencySpending({
  block,
  month,
  previousMonth,
}: {
  block: CurrencyBlock;
  month: string;
  previousMonth: string;
}) {
  const largest = block.categories.reduce((max, row) => Math.max(max, row.amount), 0);
  const previousLabel = shortMonthLabel(previousMonth);

  return (
    <Section label={block.currency}>
      <div className="grid gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="flex flex-wrap items-baseline gap-2">
            <span className="label-mono text-muted-foreground">{m.spending_total()}</span>
            <span className="type-heading-sm font-medium text-ink tabular-nums">
              {formatMoney(block.total, block.currency)}
            </span>
          </p>
          <p className="label-mono text-muted-foreground tabular-nums">
            <span className="sr-only">{m.spending_change_label()}: </span>
            {changeText(spendingChange(block.total, block.previousTotal), previousLabel)}
          </p>
        </div>
        <ul className={rowsClass}>
          {block.categories.map((row) => (
            <SpendingRow
              key={row.categoryId}
              row={row}
              currency={block.currency}
              total={block.total}
              largest={largest}
              month={month}
              previousMonth={previousMonth}
            />
          ))}
        </ul>
      </div>
    </Section>
  );
}

/** What one calendar month's expenses went to, per currency and category, against the month before. */
export function CategorySpendingPage() {
  const search = useSearch({ from: '/_app/spending' });
  const navigate = useNavigate();
  const currentMonth = today().slice(0, 7);
  const selectedMonth = search.month ?? currentMonth;
  const spending = useCategorySpending(search.month);

  const goToMonth = (month: string) =>
    void navigate({
      to: '/spending',
      search: (previous) => ({ ...previous, month: month === currentMonth ? undefined : month }),
    });

  return (
    <Sections>
      <PageHeader title={m.nav_spending()}>
        <div className="flex items-center gap-2 sm:justify-start">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.spending_previous_month()}
            onClick={() => goToMonth(shiftMonth(selectedMonth, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <p aria-live="polite" className="label-mono min-w-0 text-center text-ink">
            {monthLabel(selectedMonth)}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.spending_next_month()}
            disabled={selectedMonth >= currentMonth}
            onClick={() => goToMonth(shiftMonth(selectedMonth, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </PageHeader>

      {spending.isPending ? (
        <ListSkeleton rows={4} />
      ) : spending.error ? (
        <p role="alert" className="text-sm text-destructive">
          {spending.error.message}
        </p>
      ) : spending.data.currencies.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.spending_empty({ month: monthLabel(selectedMonth) })}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {spending.data.currencies.map((block) => (
            <CurrencySpending
              key={block.currency}
              block={block}
              month={spending.data.month}
              previousMonth={spending.data.previousMonth}
            />
          ))}
          <p className="max-w-prose py-8 text-sm text-muted-foreground md:py-12">{m.spending_installments_note()}</p>
        </>
      )}
    </Sections>
  );
}
