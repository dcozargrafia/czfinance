import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import type * as React from 'react';
import { budgetLeftText } from '#/features/budgets/budget-text';
import type { Budget } from '#/features/budgets/budgets-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { currentLocale, m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@dqfinance/ui/table';
import type { BudgetedBlock, BudgetedRow } from './budgeted-spending';
import type { SpendingFigures } from './spending-api';
import { columnMonth, shortMonth } from './spending-months';

type CurrencyBlock = BudgetedBlock<Budget>;
type CategoryRow = BudgetedRow<Budget>;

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
      search={{ type: 'expense', categoryId: row.categoryId, spentMonth: month, spentCurrency: currency }}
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

/** Under the month's amount: the budget it comes out of, and a hairline that fills as it is used. */
function BudgetUse({ budget, isUnderLink }: { budget: Budget; isUnderLink: boolean }) {
  const filled = Math.min(100, Math.max(0, budget.ratio * 100));
  return (
    // A link is 44 px tall around its text, so what follows it climbs back beside the amount.
    <div className={cn('grid gap-1.5', isUnderLink ? '-mt-2 px-3 pb-3 max-sm:px-2' : 'mt-1')}>
      <span className="text-xs font-normal text-muted-foreground">
        {m.budgets_of({ amount: formatMoney(budget.limit, budget.currency) })}
      </span>
      {/* The name's line says what is left in words. */}
      <span aria-hidden className="block h-0.5 w-full bg-line">
        <span className="block h-0.5 bg-ink" style={{ width: `${filled}%` }} />
      </span>
    </div>
  );
}

/** A row: the name chooses what the chart shows, and `cell` draws each month's amount. */
function FiguresRow({
  name,
  figures,
  budget,
  currency,
  selected,
  onSelect,
  children,
  cell,
}: {
  name: string;
  figures: SpendingFigures;
  budget?: Budget;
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
          <span className="min-w-0 transition-transform duration-500 group-hover:translate-x-1">
            <span className="block break-words">{name}</span>
            {budget && (
              // The space keeps the two apart in the button's name, which reads both.
              <span className={cn('mt-1 block text-xs tabular-nums', budget.left >= 0 && 'text-muted-foreground')}>
                {' '}
                {budgetLeftText(budget.left, budget.currency)}
              </span>
            )}
          </span>
        </button>
      </th>
      <TableCell className={cn(amountCell, 'font-medium text-ink')}>
        {cell(figures.amount, 0)}
        {budget && <BudgetUse budget={budget} isUnderLink={figures.amount !== 0} />}
      </TableCell>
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
 * first, and the total. A budget takes no column: it shows under the name and under the current month. Choosing a name shows it in the chart; an amount opens its movements.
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
            budget={row.budget}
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
