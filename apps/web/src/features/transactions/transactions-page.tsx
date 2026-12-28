import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useSources, type SourceOption } from '#/features/accounts/sources';
import { SourceSelect } from '#/features/accounts/source-select';
import { useCategories, type Category } from '#/features/categories/categories-api';
import { formatDay, isoToDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { dayAfter } from '#/shared/periods';
import { ListMore } from '#/shared/ui/list-more';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, rowsClass } from '@dqfinance/ui/page';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { toggleVariants } from '@dqfinance/ui/toggle-variants';
import { CategoryFilter } from './category-filter';
import { ConvertToTransferDialog } from './convert-to-transfer-dialog';
import { mergeProblem, type MergeProblem } from './convertible';
import { missingCategoryLabel } from './missing-category-label';
import { NewTransactionDialog } from './new-transaction-dialog';
import { parseSourceParam } from './source-param';
import { TransactionRow } from './transaction-row';
import {
  useSetTransactionsExcluded,
  useTransactionPages,
  type NewTransaction,
  type Transaction,
} from './transactions-api';

type TypeFilter = NewTransaction['type'] | 'all';
type Filters = { source: string; categoryId: string; from: string; to: string };
type FilterProps = {
  sources: SourceOption[];
  /** Undefined until they load. */
  categories: Category[] | undefined;
  type: TypeFilter;
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
};

/** Why "Merge into a transfer" is still off: the rule the two ticked rows miss. */
const mergeProblems: Record<MergeProblem, () => string> = {
  count: m.transactions_merge_pick_two,
  not_convertible: m.transactions_merge_not_convertible,
  types: m.transactions_merge_types,
  amount: m.transactions_merge_amount,
  currency: m.transactions_merge_currency,
};

/** Source, category and date range. Rendered inline on desktop and in a sheet on mobile, so the ids take a prefix. */
function FilterFields({ idPrefix, sources, categories, type, filters, onChange }: FilterProps & { idPrefix: string }) {
  return (
    <>
      <SourceSelect
        id={`${idPrefix}-source`}
        label={m.label_source()}
        emptyLabel={m.transactions_all_sources()}
        options={sources}
        value={filters.source}
        onChange={(key) => onChange({ source: key })}
      />
      <CategoryFilter
        id={`${idPrefix}-category`}
        categories={categories}
        type={type}
        value={filters.categoryId}
        onChange={(categoryId) => onChange({ categoryId })}
      />
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-from`}>{m.label_date_from()}</FieldLabel>
        <Input
          id={`${idPrefix}-from`}
          type="date"
          value={filters.from}
          onChange={(event) => onChange({ from: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-to`}>{m.label_date_to()}</FieldLabel>
        <Input
          id={`${idPrefix}-to`}
          type="date"
          value={filters.to}
          onChange={(event) => onChange({ to: event.target.value })}
        />
      </Field>
    </>
  );
}

/** Nothing to list: the search or the filters match nothing, or there is nothing recorded yet. */
function NoTransactions({ searched, onClearFilters }: { searched: boolean; onClearFilters?: () => void }) {
  const [title, description] = searched
    ? [m.transactions_search_empty(), m.transactions_search_empty_description()]
    : onClearFilters
      ? [m.transactions_filters_empty(), m.transactions_filters_empty_description()]
      : [m.transactions_empty(), m.transactions_empty_description()];
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {onClearFilters && (
        <EmptyContent>
          <Button variant="outline" onClick={onClearFilters}>
            {m.transactions_clear_filters()}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

/** The filters sheet, opened from the title row on mobile: the icon is all that fits there. */
function FiltersSheet(props: FilterProps) {
  return (
    <DialogPanel
      title={m.transactions_filters()}
      trigger={
        <Button variant="outline" size="icon" aria-label={m.transactions_filters()}>
          <SlidersHorizontal aria-hidden />
        </Button>
      }
    >
      {(close) => (
        <div className="grid gap-5">
          <FilterFields idPrefix="sheet" {...props} />
          <Button onClick={close}>{m.action_close()}</Button>
        </div>
      )}
    </DialogPanel>
  );
}

/** Movements in their list order (newest first), grouped under the day they happened. */
function groupByDay(transactions: Transaction[]) {
  const days = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const day = isoToDay(transaction.occurredAt);
    const bucket = days.get(day);
    if (bucket) bucket.push(transaction);
    else days.set(day, [transaction]);
  }
  return [...days];
}

/** `notice` sits under the title, above the filters: it is about more than the movements they list. */
export function TransactionsPage({ notice }: { notice?: ReactNode }) {
  // Filters are search params (see routes/_app/transactions.tsx), so they survive a reload.
  const search = useSearch({ from: '/_app/transactions' });
  const navigate = useNavigate();
  const type = search.type ?? 'all';
  const source = parseSourceParam(search.source);
  const filters: Filters = {
    source: source ? (search.source ?? '') : '',
    categoryId: search.categoryId ?? '',
    from: search.from ?? '',
    to: search.to ?? '',
  };
  const { sources } = useSources();
  const selected = sources.find((option) => option.key === filters.source);
  // System categories too: /spending links to them.
  const { data: categories } = useCategories(undefined, true);
  const category = categories?.find((option) => option.id === filters.categoryId);

  const setFilters = (patch: Partial<typeof search>) =>
    void navigate({ to: '/transactions', search: (previous) => ({ ...previous, ...patch }), replace: true });

  const filterProps: FilterProps = { sources, categories, type, filters, onChange: setFilters };

  // The words live in the URL, like the other filters, and the field follows it.
  const q = search.q ?? '';
  const [query, setQuery] = useState(q);
  const pushed = useRef(q);
  useEffect(() => {
    // The URL moved on its own (a back navigation): the field follows it.
    if (q === pushed.current) return;
    pushed.current = q;
    setQuery(q);
  }, [q]);
  useEffect(() => {
    if (query === q) return;
    // The words go to the URL as they are typed, but not on every keystroke.
    const timer = setTimeout(() => {
      pushed.current = query;
      setFilters({ q: query || undefined });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, q]);

  const listed = {
    limit: 100,
    type: type === 'all' ? undefined : type,
    sourceType: source?.type,
    sourceId: source?.id,
    from: filters.from || undefined,
    // The API's `to` is exclusive: the picked end day is included by sending the day after it.
    to: filters.to ? dayAfter(filters.to) : undefined,
    categoryId: filters.categoryId || undefined,
    q: q || undefined,
  };
  const transactions = useTransactionPages(listed);
  const isFiltered = Boolean(source || filters.categoryId || filters.from || filters.to || type !== 'all');
  // The words stay: they have their own field to clear, with its own message.
  const clearFilters = () =>
    setFilters({ type: undefined, source: undefined, categoryId: undefined, from: undefined, to: undefined });

  // On mobile the sheet hides the values, so each active filter shows as a chip that clears it.
  const chips = [
    source && { label: selected ? `${selected.group} · ${selected.label}` : m.label_source(), clear: { source: '' } },
    filters.categoryId && {
      label: category ? `${m.label_category()} ${category.name}` : missingCategoryLabel(categories),
      clear: { categoryId: '' },
    },
    filters.from && { label: `${m.label_date_from()} ${formatDay(filters.from)}`, clear: { from: '' } },
    filters.to && { label: `${m.label_date_to()} ${formatDay(filters.to)}`, clear: { to: '' } },
    q && { label: `${m.transactions_search()} ${q}`, clear: { q: '' } },
  ].filter((chip) => !!chip);

  // Two ticked rows become one transfer (S1d); any number can be marked as not counting (S6).
  const [ticked, setTicked] = useState<string[]>([]);
  // Another filter or search is another list: a tick left on a row out of sight would act unseen.
  const view = JSON.stringify(listed);
  const [tickedView, setTickedView] = useState(view);
  if (view !== tickedView) {
    setTickedView(view);
    setTicked([]);
  }
  const tickedIds = new Set(ticked);
  const pick = (id: string) =>
    setTicked((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  const picked = (transactions.data ?? []).filter((transaction) => tickedIds.has(transaction.id));
  const problem = mergeProblem(picked);
  const setExcluded = useSetTransactionsExcluded();
  const toExclude = picked.filter((transaction) => !transaction.excluded).map((transaction) => transaction.id);
  const toInclude = picked.filter((transaction) => transaction.excluded).map((transaction) => transaction.id);

  function setSelectionExcluded(ids: string[], excluded: boolean) {
    setExcluded.mutate({ ids, excluded }, { onSuccess: () => setTicked([]) });
  }

  return (
    <>
      <PageHeader
        title={m.transactions_title()}
        // On mobile the import and the filters sit beside the title; below lg the bottom bar's
        // "+" records a movement.
        mobileActions={
          <div className="flex items-center gap-2">
            <FiltersSheet {...filterProps} />
            <Button variant="outline" asChild>
              <Link to="/transactions/import">{m.transactions_import()}</Link>
            </Button>
          </div>
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/transactions/import">{m.transactions_import()}</Link>
            </Button>
            <NewTransactionDialog trigger={<Button variant="outline">{m.transactions_new()}</Button>} />
          </>
        }
      >
        {notice}
      </PageHeader>

      <section aria-label={m.transactions_filters()} className="grid gap-3 pb-8 lg:grid-cols-12 lg:items-end lg:gap-4">
        <div className="lg:col-span-8">
          <Field>
            <FieldLabel htmlFor="transactions-search">{m.transactions_search()}</FieldLabel>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="transactions-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={m.transactions_search_placeholder()}
                className="pl-9"
              />
            </div>
          </Field>
        </div>

        <div className="grid gap-2 lg:col-span-4">
          <span aria-hidden className="label-mono text-muted-foreground">
            {m.label_kind()}
          </span>
          <ToggleGroup
            type="single"
            className="w-full"
            aria-label={m.label_kind()}
            value={type}
            onValueChange={(value) => setFilters({ type: value as TypeFilter })}
          >
            <ToggleGroupItem value="all">{m.transactions_all_types()}</ToggleGroupItem>
            <ToggleGroupItem value="expense">{m.label_expense()}</ToggleGroupItem>
            <ToggleGroupItem value="income">{m.label_income()}</ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          {chips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={toggleVariants({ variant: 'outline' })}
              aria-label={m.transactions_remove_filter({ filter: chip.label })}
              onClick={() => setFilters(chip.clear)}
            >
              {chip.label}
              <X aria-hidden />
            </button>
          ))}
        </div>

        <div className="hidden lg:col-span-12 lg:grid lg:grid-cols-4 lg:gap-4">
          <FilterFields idPrefix="filter" {...filterProps} />
        </div>
      </section>

      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 pb-8">
          {picked[0] && (
            <ConvertToTransferDialog
              transaction={picked[0]}
              counterpart={picked[1]}
              trigger={
                <Button
                  variant="outline"
                  disabled={problem !== null}
                  title={problem ? mergeProblems[problem]() : undefined}
                >
                  {m.transactions_merge()}
                </Button>
              }
            />
          )}
          {toExclude.length > 0 && (
            <Button
              variant="outline"
              disabled={setExcluded.isPending}
              onClick={() => setSelectionExcluded(toExclude, true)}
            >
              {m.transactions_excluded_action()}
            </Button>
          )}
          {toInclude.length > 0 && (
            <Button
              variant="outline"
              disabled={setExcluded.isPending}
              onClick={() => setSelectionExcluded(toInclude, false)}
            >
              {m.transactions_included_action()}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setTicked([])}>
            {m.action_clear()}
          </Button>
          {setExcluded.error && (
            <p role="alert" className="text-sm text-destructive">
              {setExcluded.error.message}
            </p>
          )}
        </div>
      )}

      {transactions.isPending ? (
        <ListSkeleton rows={6} />
      ) : transactions.data === undefined ? (
        <p role="alert" className="text-sm text-destructive">
          {transactions.error.message}
        </p>
      ) : transactions.data.length === 0 ? (
        <NoTransactions searched={Boolean(q)} onClearFilters={isFiltered ? clearFilters : undefined} />
      ) : (
        <div className="grid gap-8">
          {groupByDay(transactions.data).map(([day, dayTransactions]) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="label-mono pb-3 text-muted-foreground">
                <time dateTime={day}>{formatDay(day)}</time>
              </h2>
              <ul className={rowsClass}>
                {dayTransactions.map((transaction) => (
                  <TransactionRow
                    key={transaction.id}
                    transaction={transaction}
                    showDate={false}
                    // A source filter makes the source the same on every row.
                    showSource={!source}
                    selection={{ checked: tickedIds.has(transaction.id), onToggle: () => pick(transaction.id) }}
                  />
                ))}
              </ul>
            </section>
          ))}
          <ListMore query={transactions} shown={transactions.data.length} />
        </div>
      )}
    </>
  );
}
