import { Link } from '@tanstack/react-router';
import { useBudgets } from '#/features/budgets/budgets-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { useSpendingHistory, type SpendingHistory } from '#/features/spending/spending-api';
import { m } from '#/shared/i18n';
import { isLoading, isMissing } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatMoney } from '#/shared/money';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, Section, rowsClass } from '@dqfinance/ui/page';
import { USUAL_MONTHS } from './overview-period';
import { toWatch, type WatchReason } from './to-watch';
import { ViewAll } from './view-all';

type CategoryRow = SpendingHistory['currencies'][number]['categories'][number];

/** The two texts of a reason: what the category is measured against, and how it stands. */
function reasonText(reason: WatchReason, currency: string) {
  const money = (amount: number) => formatMoney(amount, currency);
  if (reason.kind === 'average') {
    return {
      against: `${m.spending_average()} ${money(reason.average)}`,
      standing: m.overview_watch_above({ amount: money(reason.above) }),
    };
  }
  return {
    against: `${m.budgets_limit()} ${money(reason.limit)}`,
    standing:
      reason.left < 0
        ? `${m.budgets_over_limit()} ${money(-reason.left)}`
        : m.overview_watch_left({ amount: money(reason.left) }),
  };
}

/** A category that needs a look; it opens on `/spending`, over the months its average covers. */
function WatchRow({ row, currency }: { row: CategoryRow & { reason: WatchReason }; currency: string }) {
  const { against, standing } = reasonText(row.reason, currency);
  return (
    <li>
      <Link
        to="/spending"
        search={{ months: USUAL_MONTHS, category: row.categoryId, currency }}
        className="group grid min-h-11 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4"
      >
        <span className="flex min-w-0 items-center gap-2 text-ink">
          {(row.icon || row.color) && <CategoryMark icon={row.icon} color={row.color} />}
          {/* Underlined at rest: a touch screen has no hover to tell that the row opens something. */}
          <span className="min-w-0 truncate underline decoration-line-strong decoration-1 underline-offset-4 transition-colors duration-300 group-hover:decoration-ink">
            {row.name}
          </span>
        </span>
        <span className="text-right font-medium whitespace-nowrap text-ink tabular-nums">
          {formatMoney(row.amount, currency)}
        </span>
        <span className="label-mono text-muted-foreground tabular-nums">{against}</span>
        <span className="label-mono text-right text-ink tabular-nums">{standing}</span>
      </Link>
    </li>
  );
}

/**
 * The categories of the current month that need a look, per currency (the API sends the primary one
 * first), each with its reason. The figures are those of `/spending` and `/budgets`: this block only
 * chooses which ones to show.
 */
export function OverviewWatch() {
  const history = useSpendingHistory(USUAL_MONTHS);
  const budgets = useBudgets();
  const blocks = (history.data?.currencies ?? [])
    .map((block) => ({ currency: block.currency, rows: toWatch(block, budgets.data ?? []) }))
    .filter((block) => block.rows.length > 0);
  // With several currencies in play a lone block still says which one it is about.
  const isLabelled = (history.data?.currencies.length ?? 0) > 1;

  return (
    <Section
      label={m.overview_watch()}
      action={<ViewAll to="/spending" search={{ months: USUAL_MONTHS }} label={m.nav_spending()} />}
    >
      <LoadError queries={[history, budgets]} />
      {isMissing(history) || isMissing(budgets) ? null : isLoading(history) || isLoading(budgets) ? (
        <ListSkeleton rows={2} />
      ) : blocks.length === 0 ? (
        <p className="text-muted-foreground">{m.overview_watch_empty()}</p>
      ) : (
        <div className="grid gap-8">
          {blocks.map((block) => (
            <div key={block.currency} className="grid content-start gap-4">
              {isLabelled && (
                <h3>
                  <Eyebrow>{block.currency}</Eyebrow>
                </h3>
              )}
              <ul aria-label={block.currency} className={rowsClass}>
                {block.rows.map((row) => (
                  <WatchRow key={row.categoryId} row={row} currency={block.currency} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
