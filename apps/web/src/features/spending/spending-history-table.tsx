import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import type * as React from 'react';
import { CategoryMark } from '#/features/categories/category-mark';
import { currentLocale, m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@dqfinance/ui/table';
import type { SpendingFigures, SpendingHistory } from './spending-api';
import { columnMonth, monthRange, shortMonth } from './spending-months';

type CurrencyBlock = SpendingHistory['currencies'][number];
type CategoryRow = CurrencyBlock['categories'][number];

// The first column stays in sight while the months scroll under it, so it paints its own background.
const nameCell = 'sticky left-0 z-10 bg-canvas text-left font-normal';
// Under collapsed borders that background would cover the hairlines, so each cell draws its own.
const cellHairlines =
  'border-separate border-spacing-0 [&_td]:border-b [&_td]:border-line [&_th]:border-b [&_th]:border-line';
// A link brings the cell's padding with it, so the whole cell is the target.
const amountCell = 'text-right whitespace-nowrap tabular-nums has-[a]:p-0';

/** An amount that opens the movements behind it; a month that spent nothing has none to open. */
function MonthAmount({
  row,
  month,
  label,
  amount,
  currency,
}: {
  row: CategoryRow;
  month: string;
  label: string;
  amount: number;
  currency: string;
}) {
  const text = formatMoney(amount, currency);
  if (amount === 0) return text;
  return (
    <Link
      to="/transactions"
      search={{ type: 'expense', categoryId: row.categoryId, ...monthRange(month) }}
      aria-label={m.spending_open_movements({ name: row.name, month: label, amount: text })}
      className="group flex min-h-11 items-center justify-end px-3 max-sm:px-2"
    >
      {/* Underlined at rest: a touch screen has no hover to tell a link from the average beside it. */}
      <span className="underline decoration-line-strong decoration-1 underline-offset-4 transition-colors duration-300 group-hover:decoration-ink">
        {text}
      </span>
    </Link>
  );
}

/** A row: the name chooses what the chart shows, and `cell` draws each month's amount. */
function FiguresRow({
  name,
  figures,
  currency,
  selected,
  onSelect,
  children,
  cell,
}: {
  name: string;
  figures: SpendingFigures;
  currency: string;
  selected: boolean;
  onSelect: () => void;
  children?: React.ReactNode;
  /** The amount of a column: 0 is the current month, then each earlier one. */
  cell: (amount: number, column: number) => React.ReactNode;
}) {
  const background = selected && 'bg-surface';
  return (
    <TableRow className={cn('hover:bg-transparent', background)}>
      <th scope="row" className={cn(nameCell, 'p-0', background)}>
        {selected && <span aria-hidden className="absolute inset-y-0 left-0 w-px bg-signal" />}
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="group flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-ink max-sm:px-2"
        >
          {children}
          <span className="min-w-0 break-words transition-transform duration-500 group-hover:translate-x-1">
            {name}
          </span>
        </button>
      </th>
      <TableCell className={cn(amountCell, 'font-medium text-ink')}>{cell(figures.amount, 0)}</TableCell>
      <TableCell className={cn(amountCell, 'font-medium text-ink')}>
        {figures.average === null ? '-' : formatMoney(figures.average, currency)}
      </TableCell>
      {figures.earlierAmounts.map((amount, index) => (
        <TableCell key={index} className={cn(amountCell, 'text-soft')}>
          {cell(amount, index + 1)}
        </TableCell>
      ))}
    </TableRow>
  );
}

/**
 * One currency's categories: the current month so far, the average, then each earlier month, newest
 * first, and the total. Choosing a name shows it in the chart; an amount opens its movements.
 */
export function SpendingHistoryTable({
  block,
  month,
  earlierMonths,
  selectedId,
  onSelect,
}: {
  block: CurrencyBlock;
  month: string;
  earlierMonths: string[];
  /** The chosen category, or undefined for the total. */
  selectedId: string | undefined;
  onSelect: (categoryId: string | undefined) => void;
}) {
  const locale = currentLocale();
  const months = [month, ...earlierMonths];
  const labels = [
    m.spending_month_so_far({ month: shortMonth(month, locale) }),
    ...earlierMonths.map((at) => columnMonth(at, month, locale)),
  ];
  const { currency } = block;

  return (
    <Table className={cellHairlines} aria-label={m.spending_table_label({ currency })}>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {/* Above the names: a wrapped header ends mid-pixel, and the cell under it would paint over its line. */}
          <TableHead className={cn(nameCell, 'z-20')}>{m.label_category()}</TableHead>
          {/* The longest label of the three columns a phone shows: it wraps there so they fit. */}
          <TableHead className="text-right max-sm:whitespace-normal">{labels[0]}</TableHead>
          <TableHead className="text-right">{m.spending_average()}</TableHead>
          {labels.slice(1).map((label, index) => (
            <TableHead key={earlierMonths[index]} className="text-right">
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {block.categories.map((row) => (
          <FiguresRow
            key={row.categoryId}
            name={row.name}
            figures={row}
            currency={currency}
            selected={row.categoryId === selectedId}
            onSelect={() => onSelect(row.categoryId)}
            cell={(amount, column) => (
              <MonthAmount
                row={row}
                month={months[column]!}
                label={labels[column]!}
                amount={amount}
                currency={currency}
              />
            )}
          >
            {(row.icon || row.color) && <CategoryMark icon={row.icon} color={row.color} />}
          </FiguresRow>
        ))}
      </TableBody>
      <TableFooter>
        <FiguresRow
          name={m.spending_total()}
          figures={block.total}
          currency={currency}
          selected={selectedId === undefined}
          onSelect={() => onSelect(undefined)}
          cell={(amount) => formatMoney(amount, currency)}
        />
      </TableFooter>
    </Table>
  );
}
