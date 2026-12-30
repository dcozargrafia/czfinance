import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { SetBudget } from '#/features/budgets/budget-dialogs';
import { useBudgets, type Budget } from '#/features/budgets/budgets-api';
import { useCategories } from '#/features/categories/categories-api';
import { useSettings } from '#/features/settings/settings-api';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, Sections } from '@dqfinance/ui/page';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { withBudgets, type BudgetedBlock } from './budgeted-spending';
import { CategoryFigures } from './category-figures';
import { useSpendingHistory, type SpendingHistory } from './spending-api';
import { SpendingHistoryChart } from './spending-history-chart';
import { SpendingHistoryTable } from './spending-history-table';
import { DEFAULT_PERIOD, PERIODS, type Period, type SpendingSearch } from './spending-search';

/** One currency: the chart of the chosen row, or of everything, above the table that chooses it. */
function CurrencySpending({
  block,
  history,
  categoryId,
  onSelect,
}: {
  block: BudgetedBlock<Budget>;
  history: SpendingHistory;
  categoryId: string | undefined;
  onSelect: (categoryId: string | undefined) => void;
}) {
  // A link can name a category that spent nothing in this period: the total answers instead.
  const selected = block.categories.find((row) => row.categoryId === categoryId);

  return (
    <Section label={block.currency}>
      <div className="grid gap-8">
        <SpendingHistoryChart
          title={selected?.name ?? m.spending_everything()}
          currency={block.currency}
          month={history.month}
          earlierMonths={history.earlierMonths}
          figures={selected ?? block.total}
          budget={selected?.budget?.limit}
          hasSummary={!selected}
        />
        {selected && <CategoryFigures row={selected} currency={block.currency} month={history.month} />}
        <SpendingHistoryTable
          block={block}
          month={history.month}
          earlierMonths={history.earlierMonths}
          selectedId={selected?.categoryId}
          onSelect={onSelect}
        />
      </div>
    </Section>
  );
}

/**
 * Brings the block of a link's category into view when others come before it. Only on arrival: a
 * choice made on the page leaves the page where it is.
 */
function useArrivalScroll(currency: string | undefined, currencies: string[] | undefined) {
  const [arrivedAt] = useState(currency);
  const target = useRef<HTMLDivElement>(null);
  const isPending = useRef(true);
  useEffect(() => {
    if (!currencies || !isPending.current) return;
    isPending.current = false;
    if (arrivedAt && currencies.indexOf(arrivedAt) > 0) target.current?.scrollIntoView();
  }, [arrivedAt, currencies]);
  return { arrivedAt, target };
}

/** How each category is doing: the current month against the average of the ones before it and its budget. */
export function CategorySpendingPage() {
  const search = useSearch({ from: '/_app/spending' });
  const navigate = useNavigate();
  const period = search.months ?? DEFAULT_PERIOD;
  const history = useSpendingHistory(period);
  const budgets = useBudgets();
  // The system ones too, since a budget set by an agent can name one.
  const categories = useCategories(undefined, true);
  const settings = useSettings();
  const reads = [history, budgets, categories, settings];
  const primaryCurrency = settings.data?.primaryCurrency;

  const blocks =
    history.data && !reads.some(isLoading)
      ? withBudgets(history.data, budgets.data, categories.data ?? [], primaryCurrency)
      : undefined;
  const { arrivedAt, target } = useArrivalScroll(
    search.category && search.currency,
    blocks?.map((block) => block.currency),
  );

  // A category that already has a budget changes it from its own figures, so nothing is overwritten here.
  const unbudgeted =
    budgets.data &&
    categories.data?.filter(
      (category) =>
        category.kind === 'expense' &&
        !category.systemKey &&
        !budgets.data.some((budget) => budget.categoryId === category.id),
    );

  // Named one by one, so an older link's `?month=` does not travel in the links shared from here.
  const { months, category, currency } = search;
  // Each choice replaces the entry: Back leaves the page instead of undoing the choices one by one.
  const choose = (patch: SpendingSearch) =>
    void navigate({
      to: '/spending',
      search: { months, category, currency, ...patch },
      replace: true,
      resetScroll: false,
    });

  return (
    <Sections>
      <PageHeader
        title={m.nav_spending()}
        actions={
          unbudgeted?.length !== 0 && (
            <SetBudget
              categories={unbudgeted}
              currency={primaryCurrency ?? ''}
              disabled={!unbudgeted || !primaryCurrency}
              onSaved={({ categoryId, currency }) => choose({ category: categoryId, currency })}
            />
          )
        }
      >
        <p className="max-w-prose text-sm text-muted-foreground">{m.spending_hint()}</p>
        <ToggleGroup
          type="single"
          aria-label={m.history_range()}
          value={String(period)}
          onValueChange={(value: string) => {
            const months = Number(value) as Period;
            choose({ months: months === DEFAULT_PERIOD ? undefined : months });
          }}
        >
          {PERIODS.map((months) => (
            <ToggleGroupItem key={months} value={String(months)}>
              {m.spending_period({ count: months })}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PageHeader>

      <LoadError queries={reads} />
      {reads.some(isLoading) ? (
        <ListSkeleton rows={4} />
      ) : blocks === undefined || history.data === undefined ? null : blocks.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.spending_empty()}</EmptyTitle>
            <EmptyDescription>{m.budgets_hint()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {blocks.map((block) => (
            <div key={block.currency} ref={block.currency === arrivedAt ? target : undefined}>
              <CurrencySpending
                block={block}
                history={history.data}
                // The same category can spend in two currencies, so the choice names its own.
                categoryId={search.currency === block.currency ? search.category : undefined}
                onSelect={(category) => choose({ category, currency: category && block.currency })}
              />
            </div>
          ))}
          <p className="max-w-prose py-8 text-sm text-muted-foreground md:py-12">{m.spending_installments_note()}</p>
        </>
      )}
    </Sections>
  );
}
