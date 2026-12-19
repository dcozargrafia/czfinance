import { useBudgets } from '#/features/budgets/budgets-api';
import { CategoryMark } from '#/features/categories/category-mark';
import type { CategorySpending } from '#/features/spending/spending-api';
import { belowOnePercent, spendingShare } from '#/features/spending/spending-change';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { ListSkeleton } from '#/shared/ui/list-skeleton';
import { Eyebrow, Section, rowsClass } from '#/shared/ui/page';
import { ViewAll } from './view-all';

/** The most categories the overview lists; the full month lives on `/spending` and `/budgets`. */
const TOP = 5;

type CurrencyBlock = CategorySpending['currencies'][number];
type CategoryRow = CurrencyBlock['categories'][number];

/** Rounded to one decimal, so the rendered geometry stays clean without losing the comparison. */
const rounded = (value: number) => Math.round(value * 10) / 10;
const pct = (value: number) => `${rounded(value)}%`;

/**
 * One category: its amount, its bar, and the limit as a mark on the same bar. Every bar shares the
 * largest spend of its currency's list, so their lengths stay comparable; overspending is the bar
 * passing the mark. The amount comes from the by-category spending, never from the budget.
 */
function SpendingRow({
  row,
  currency,
  total,
  largest,
  limit,
}: {
  row: CategoryRow;
  currency: string;
  total: number;
  largest: number;
  limit?: number;
}) {
  const width = largest > 0 ? (row.amount / largest) * 100 : 0;
  // A limit past the largest spend sits at the end of the track instead of overflowing it.
  const mark = limit === undefined || largest <= 0 ? undefined : Math.min(100, (limit / largest) * 100);
  const markRounded = mark === undefined ? undefined : rounded(mark);
  const share = spendingShare(row.amount, total);
  const difference = limit === undefined ? 0 : limit - row.amount;
  const over = limit !== undefined && difference < 0;

  return (
    <li className="grid gap-2.5 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-ink">
          <CategoryMark icon={row.icon} color={row.color} />
          <span className="min-w-0 truncate">{row.name}</span>
        </span>
        <span className="whitespace-nowrap text-ink tabular-nums">
          <span className="sr-only">{m.label_expense()}: </span>
          {formatSignedAmount('expense', row.amount, currency)}
        </span>
      </div>
      {/* The bar and its mark are decoration: the row's text already carries every figure. */}
      <div aria-hidden className="relative h-[3px] w-full bg-surface">
        <span className="absolute inset-y-0 left-0 block bg-ink" style={{ width: pct(width) }} />
        {markRounded !== undefined && (
          // At the end of the scale the 1px mark anchors to the right edge so it stays inside the
          // track instead of jutting past it; every other mark keeps its exact scale position.
          <span
            className="absolute -top-[3px] -bottom-[3px] w-px bg-signal"
            style={markRounded === 100 ? { right: 0 } : { left: pct(markRounded) }}
          />
        )}
      </div>
      <div className="label-mono flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-muted-foreground tabular-nums">
        <span className={over ? 'text-ink' : undefined}>
          {limit === undefined
            ? belowOnePercent(row.amount, total)
              ? m.spending_share_below_one()
              : m.spending_share({ percent: share })
            : `${over ? m.budgets_over_limit() : m.budgets_left()} ${formatMoney(Math.abs(difference), currency)}`}
        </span>
        <span>
          {limit === undefined
            ? m.overview_spending_no_limit()
            : `${m.budgets_limit()} ${formatMoney(limit, currency)}`}
        </span>
      </div>
    </li>
  );
}

/** One currency's top categories: its own scale, never summed or converted with another currency. */
function CurrencySpending({
  block,
  limits,
  labelled,
}: {
  block: CurrencyBlock;
  limits: Map<string, number>;
  labelled: boolean;
}) {
  // The API sorts the categories largest first; the cap keeps the five biggest of the month.
  const rows = block.categories.slice(0, TOP);
  const largest = rows.reduce((max, row) => Math.max(max, row.amount), 0);

  return (
    <div className="grid content-start gap-4">
      {labelled && (
        <h3>
          <Eyebrow>{block.currency}</Eyebrow>
        </h3>
      )}
      <ul aria-label={block.currency} className={rowsClass}>
        {rows.map((row) => (
          <SpendingRow
            key={row.categoryId}
            row={row}
            currency={block.currency}
            total={block.total}
            largest={largest}
            limit={limits.get(`${row.categoryId}|${block.currency}`)}
          />
        ))}
      </ul>
    </div>
  );
}

/** What the block reads from the month's spending query; the page owns the query so it renumbers. */
export type SpendingQuery = { isPending: boolean; error: Error | null; data?: CategorySpending };

/**
 * The month's top 5 categories by spending, per currency (the API sends the primary one first),
 * each with its bar and, where the category has a budget, its monthly limit as a mark on that bar.
 * The amounts come from `/api/spending/by-category` and only the limit from `/api/budgets`, so the
 * figures match `/spending`. The page only renders it when the month has spending (S12).
 */
export function OverviewSpending({ spending }: { spending: SpendingQuery }) {
  const budgets = useBudgets();

  const blocks = spending.data?.currencies ?? [];
  const pending = spending.isPending || budgets.isPending;
  const error = spending.error ?? budgets.error;
  const limits = new Map(
    (budgets.data ?? []).map((budget) => [`${budget.categoryId}|${budget.currency}`, budget.limit]),
  );

  return (
    <Section label={m.overview_spending()} action={<ViewAll to="/budgets" label={m.budgets_title()} />}>
      {pending ? (
        <ListSkeleton rows={TOP} />
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      ) : (
        <div className="grid gap-8">
          {blocks.map((block) => (
            <CurrencySpending key={block.currency} block={block} limits={limits} labelled={blocks.length > 1} />
          ))}
        </div>
      )}
    </Section>
  );
}
