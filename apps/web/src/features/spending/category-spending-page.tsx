import { useNavigate, useSearch } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { Empty, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, Sections } from '@dqfinance/ui/page';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { useSpendingHistory, type SpendingHistory } from './spending-api';
import { SpendingHistoryChart } from './spending-history-chart';
import { SpendingHistoryTable } from './spending-history-table';
import { DEFAULT_PERIOD, PERIODS, type Period, type SpendingSearch } from './spending-search';

type CurrencyBlock = SpendingHistory['currencies'][number];

/** One currency: the chart of the chosen row, or of everything, above the table that chooses it. */
function CurrencySpending({
  block,
  history,
  categoryId,
  onSelect,
}: {
  block: CurrencyBlock;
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
        />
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

/** What is normal in each category: the current month against the average of the ones before it. */
export function CategorySpendingPage() {
  const search = useSearch({ from: '/_app/spending' });
  const navigate = useNavigate();
  const period = search.months ?? DEFAULT_PERIOD;
  const history = useSpendingHistory(period);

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
      <PageHeader title={m.nav_spending()}>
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

      <LoadError queries={[history]} />
      {isLoading(history) ? (
        <ListSkeleton rows={4} />
      ) : history.data === undefined ? null : history.data.currencies.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.spending_empty()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {history.data.currencies.map((block) => (
            <CurrencySpending
              key={block.currency}
              block={block}
              history={history.data}
              // The same category can spend in two currencies, so the choice names its own.
              categoryId={search.currency === block.currency ? search.category : undefined}
              onSelect={(category) => choose({ category, currency: category && block.currency })}
            />
          ))}
          <p className="max-w-prose py-8 text-sm text-muted-foreground md:py-12">{m.spending_installments_note()}</p>
        </>
      )}
    </Sections>
  );
}
