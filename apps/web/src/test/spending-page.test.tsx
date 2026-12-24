import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import type { SpendingHistoryChartProps } from '#/features/spending/spending-history-chart-graph';
import { spendingSearch, type SpendingSearch } from '#/features/spending/spending-search';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));

// jsdom lays nothing out, so Recharts draws nothing: the props are what the page decides.
vi.mock('#/features/spending/spending-history-chart', () => ({
  SpendingHistoryChart: ({ title, currency, figures }: SpendingHistoryChartProps) => (
    <p data-testid={`chart-${currency}`}>
      {title} {figures.amount} {String(figures.average)}
    </p>
  ),
}));

const router = vi.hoisted(() => ({
  search: {} as SpendingSearch,
  navigate: vi.fn(),
}));

// The router turns the search object into the href; the row links are what this suite observes.
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    'aria-label': label,
  }: {
    children?: ReactNode;
    to: string;
    search?: Record<string, string | undefined>;
    'aria-label'?: string;
  }) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(search ?? {})) {
      if (value !== undefined) query.set(key, value);
    }
    const params = query.toString();
    return (
      <a href={params ? `${to}?${params}` : to} aria-label={label}>
        {children}
      </a>
    );
  },
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
}));

const row = (categoryId: string, name: string, amount: number, average: number, earlierAmounts: number[]) => ({
  categoryId,
  name,
  icon: null,
  color: null,
  amount,
  average,
  earlierAmounts,
});

const HISTORY = {
  month: '2026-12',
  earlierMonths: ['2026-11', '2026-10', '2026-09'],
  currencies: [
    {
      currency: 'EUR',
      total: { amount: 150, average: 210, earlierAmounts: [370, 80, 180] },
      categories: [
        row('cat-food', 'Food', 150, 110, [170, 80, 80]),
        row('cat-clothes', 'Clothes', 0, 100, [200, 0, 100]),
      ],
    },
    {
      currency: 'COP',
      total: { amount: 1000, average: 0, earlierAmounts: [0, 0, 0] },
      categories: [row('cat-food', 'Food', 1000, 0, [0, 0, 0])],
    },
  ],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CategorySpendingPage />
    </QueryClientProvider>,
  );
}

const table = (currency: string) => screen.findByRole('table', { name: m.spending_table_label({ currency }) });
const cells = (tableRow: HTMLElement) =>
  within(tableRow)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

/** The search the last navigation asked for; an undefined key is absent from the URL. */
const nextSearch = () => {
  const [options] = router.navigate.mock.lastCall as [{ search: SpendingSearch }];
  return JSON.parse(JSON.stringify(options.search)) as SpendingSearch;
};

describe('spending page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = {};
    router.navigate.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists each category with its month, average and earlier months, and a total row (#142)', async () => {
    respond('spending.history.$get', HISTORY);
    renderPage();

    const [header, food, clothes, total] = within(await table('EUR')).getAllByRole('row');
    expect(
      within(header!)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Category', 'Dec, so far', 'Average', 'Nov', 'Oct', 'Sep']);
    const eur = (amount: number) => formatMoney(amount, 'EUR');
    expect(cells(food!)).toEqual([150, 110, 170, 80, 80].map(eur));
    expect(cells(clothes!)).toEqual([0, 100, 200, 0, 100].map(eur));
    expect(total!.textContent).toContain(m.spending_total());
    expect(cells(total!)).toEqual([150, 210, 370, 80, 180].map(eur));
  });

  it('charts the total of each currency until a row is chosen (#142)', async () => {
    router.search = { months: 6 };
    respond('spending.history.$get', HISTORY);
    renderPage();

    expect((await screen.findByTestId('chart-EUR')).textContent).toBe(`${m.spending_everything()} 150 210`);
    fireEvent.click(within(await table('EUR')).getByRole('button', { name: 'Clothes' }));
    expect(nextSearch()).toEqual({ months: 6, category: 'cat-clothes', currency: 'EUR' });
    fireEvent.click(within(await table('EUR')).getByRole('button', { name: m.spending_total() }));
    expect(nextSearch()).toEqual({ months: 6 });
  });

  it('charts the category of the link in its own currency only (#142)', async () => {
    router.search = { category: 'cat-food', currency: 'EUR' };
    respond('spending.history.$get', HISTORY);
    renderPage();

    expect((await screen.findByTestId('chart-EUR')).textContent).toBe('Food 150 110');
    expect(screen.getByTestId('chart-COP').textContent).toBe(`${m.spending_everything()} 1000 0`);
    const chosen = within(await table('EUR')).getByRole('button', { name: 'Food' });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
  });

  it('charts the total when the link names a category outside the period (#142)', async () => {
    router.search = { category: 'cat-gone', currency: 'EUR' };
    respond('spending.history.$get', HISTORY);
    renderPage();

    expect((await screen.findByTestId('chart-EUR')).textContent).toBe(`${m.spending_everything()} 150 210`);
  });

  it('reads the period of the link, and keeps the default one out of it (#142)', async () => {
    router.search = { months: 12 };
    respond('spending.history.$get', HISTORY);
    renderPage();

    await table('EUR');
    expect(calls.find((call) => call.path.endsWith('spending.history.$get'))?.args).toEqual([
      { query: { months: 12 } },
    ]);
    fireEvent.click(screen.getByRole('radio', { name: m.spending_period({ count: 6 }) }));
    expect(nextSearch()).toEqual({ months: 6 });
    fireEvent.click(screen.getByRole('radio', { name: m.spending_period({ count: 3 }) }));
    expect(nextSearch()).toEqual({});
  });

  it('opens the movements of a category in a month, and none for a month at zero (#142)', async () => {
    respond('spending.history.$get', HISTORY);
    renderPage();

    const [, food, clothes, total] = within(await table('EUR')).getAllByRole('row');
    const november = within(food!).getAllByRole('link')[1]!;
    expect(november.getAttribute('aria-label')).toBe(
      m.spending_open_movements({ name: 'Food', month: 'Nov', amount: formatMoney(170, 'EUR') }),
    );
    const href = new URL(november.getAttribute('href')!, 'http://localhost');
    expect(href.pathname).toBe('/transactions');
    expect(Object.fromEntries(href.searchParams)).toEqual({
      type: 'expense',
      categoryId: 'cat-food',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(within(clothes!).getAllByRole('link')).toHaveLength(2);
    expect(within(total!).queryByRole('link')).toBeNull();
  });

  it('shows a dash for the average of a first month (#142)', async () => {
    const figures = { amount: 5, average: null, earlierAmounts: [] };
    const categories = [{ ...row('cat-food', 'Food', 5, 0, []), ...figures }];
    respond('spending.history.$get', {
      month: '2026-12',
      earlierMonths: [],
      currencies: [{ currency: 'EUR', total: figures, categories }],
    });
    renderPage();

    const [, food] = within(await table('EUR')).getAllByRole('row');
    expect(cells(food!)).toEqual([formatMoney(5, 'EUR'), '-']);
  });

  it('shows the empty state without spending, not an alert (#142)', async () => {
    respond('spending.history.$get', { month: '2026-12', earlierMonths: [], currencies: [] });
    renderPage();

    expect(await screen.findByText(m.spending_empty())).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('spending search', () => {
  it('drops the month of an older link and a period the page does not offer (#142)', () => {
    expect(spendingSearch.parse({ month: '2026-11' })).toEqual({});
    expect(spendingSearch.parse({ months: 5, category: 'cat-food', currency: 'EUR' })).toEqual({
      category: 'cat-food',
      currency: 'EUR',
    });
  });
});
