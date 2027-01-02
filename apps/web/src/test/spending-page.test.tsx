import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import type { SpendingHistoryChartProps } from '#/features/spending/spending-history-chart-graph';
import { spendingSearch, type SpendingSearch } from '#/features/spending/spending-search';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// jsdom lays nothing out, so Recharts draws nothing: the props are what the page decides.
vi.mock('#/features/spending/spending-history-chart', () => ({
  SpendingHistoryChart: ({ title, currency, figures, budget }: SpendingHistoryChartProps) => (
    <p data-testid={`chart-${currency}`}>
      {title} {figures.amount} {String(figures.average)}
      {budget !== undefined && ` / ${budget}`}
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
  createFileRoute: () => (options: unknown) => options,
  redirect: (options: unknown) => options,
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

const category = (id: string, name: string) => ({
  id,
  name,
  kind: 'expense',
  systemKey: null,
  icon: null,
  color: null,
});
const CATEGORIES = [category('cat-food', 'Food'), category('cat-clothes', 'Clothes'), category('cat-gifts', 'Gifts')];

const budget = (categoryId: string, limit: number, spent: number, currency = 'EUR') => ({
  id: `budget-${categoryId}`,
  categoryId,
  currency,
  limit,
  spent,
  left: limit - spent,
  ratio: spent / limit,
  close: limit - spent <= limit / 5,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <CategorySpendingPage />
      </AppUiStrings>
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
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('budgets.$get', []);
    respond('categories.$get', CATEGORIES);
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
      spentMonth: '2026-11',
      spentCurrency: 'EUR',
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

  describe('budgets (#187)', () => {
    const eur = (amount: number) => formatMoney(amount, 'EUR');
    const NOTHING = { month: '2026-12', earlierMonths: [], currencies: [] };
    const button = (name: string | RegExp) => screen.findByRole('button', { name });
    const type = async (amount: string) => {
      const input = await screen.findByLabelText(new RegExp(`^${m.budgets_monthly()}`));
      fireEvent.change(input, { target: { value: amount } });
      fireEvent.submit(input.closest('form')!);
    };
    const sent = (path: string) => calls.filter((call) => call.path.endsWith(path)).map((call) => call.args[0]);

    it('says in the table what each budget is and what is left or over, in its currency only', async () => {
      respond('spending.history.$get', HISTORY);
      respond('budgets.$get', [budget('cat-food', 100, 150), budget('cat-clothes', 80, 0)]);
      renderPage();

      const [, food, clothes] = within(await table('EUR')).getAllByRole('row');
      expect(within(food!).getByRole('button').textContent).toBe(`Food ${m.budgets_over()} ${eur(50)}`);
      expect(cells(food!)[0]).toBe(`${eur(150)}${m.budgets_of({ amount: eur(100) })}`);
      expect(within(clothes!).getByRole('button').textContent).toContain(m.overview_watch_left({ amount: eur(80) }));
      const [, foodInCop] = within(await table('COP')).getAllByRole('row');
      expect(within(foodInCop!).getByRole('button').textContent).toBe('Food');
    });

    it('lists a category with a budget that spent nothing, at zero', async () => {
      router.search = { category: 'cat-gifts', currency: 'EUR' };
      respond('spending.history.$get', HISTORY);
      respond('budgets.$get', [budget('cat-gifts', 50, 0)]);
      renderPage();

      const gifts = within(await table('EUR')).getAllByRole('row')[3]!;
      expect(gifts.textContent).toContain('Gifts');
      expect(cells(gifts).slice(1)).toEqual([0, 0, 0, 0].map(eur));
      expect(screen.getByTestId('chart-EUR').textContent).toBe('Gifts 0 0 / 50');
    });

    it('shows the budgets when nothing was ever spent, with no average', async () => {
      respond('spending.history.$get', NOTHING);
      respond('budgets.$get', [budget('cat-gifts', 50, 0)]);
      renderPage();

      const [, gifts] = within(await table('EUR')).getAllByRole('row');
      expect(cells(gifts!)[1]).toBe('-');
      expect(screen.queryByText(m.spending_empty())).toBeNull();
    });

    it('changes the budget of the chosen category in its own currency', async () => {
      router.search = { category: 'cat-food', currency: 'COP' };
      respond('spending.history.$get', HISTORY);
      respond('budgets.$get', [budget('cat-food', 2000, 1000, 'COP')]);
      renderPage();

      expect((await screen.findByTestId('chart-COP')).textContent).toBe('Food 1000 0 / 2000');
      fireEvent.click(await button(m.budgets_change()));
      expect((await screen.findByLabelText<HTMLInputElement>(/\(COP\)$/)).value).toBe('2000');
      await type('3000');
      await waitFor(() =>
        expect(sent('budgets.$post')).toEqual([{ json: { categoryId: 'cat-food', amount: 3000, currency: 'COP' } }]),
      );
    });

    it('removes a budget after asking', async () => {
      router.search = { category: 'cat-food', currency: 'EUR' };
      respond('spending.history.$get', HISTORY);
      respond('budgets.$get', [budget('cat-food', 100, 150)]);
      renderPage();

      fireEvent.click(await button(m.budgets_remove()));
      expect(sent('budgets.:id.$delete')).toEqual([]);
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: m.budgets_remove() }));
      await waitFor(() => expect(sent('budgets.:id.$delete')).toEqual([{ param: { id: 'budget-cat-food' } }]));
    });

    it('sets one from the header for a category without it, and chooses that category', async () => {
      respond('spending.history.$get', NOTHING);
      respond('budgets.$get', [budget('cat-food', 100, 0)]);
      respond('budgets.$post', { id: 'new', categoryId: 'cat-clothes', currency: 'EUR', limit: 60 });
      renderPage();

      await table('EUR');
      fireEvent.click(await button(m.budgets_new()));
      await type('60');
      await waitFor(() => expect(nextSearch()).toEqual({ category: 'cat-clothes', currency: 'EUR' }));
      expect(sent('budgets.$post')).toEqual([{ json: { categoryId: 'cat-clothes', amount: 60, currency: 'EUR' } }]);
    });

    it('sets one from the chosen category, in the currency of its block', async () => {
      router.search = { category: 'cat-food', currency: 'COP' };
      respond('spending.history.$get', HISTORY);
      renderPage();

      await table('COP');
      const inFigures = screen.getAllByRole('button', { name: m.budgets_new() })[1]!;
      fireEvent.click(inFigures);
      // The refresh brings the new budget, which takes this very button and its form off the page.
      respond('budgets.$get', [budget('cat-food', 9000, 1000, 'COP')]);
      await type('9000');
      await waitFor(() =>
        expect(sent('budgets.$post')).toEqual([{ json: { categoryId: 'cat-food', amount: 9000, currency: 'COP' } }]),
      );
      expect(await button(m.budgets_change())).toBeTruthy();
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(m.budgets_created()));
    });

    it('says where the budget is when the category has it in another currency', async () => {
      router.search = { category: 'cat-food', currency: 'COP' };
      respond('spending.history.$get', HISTORY);
      respond('budgets.$get', [budget('cat-food', 100, 150)]);
      renderPage();

      expect(await screen.findByText(m.budgets_elsewhere({ currency: 'EUR' }))).toBeTruthy();
      expect(screen.getAllByRole('button', { name: m.budgets_new() })).toHaveLength(1);
      expect(screen.getByTestId('chart-COP').textContent).toBe('Food 1000 0');
    });

    it('offers no new budget once every category has one', async () => {
      respond('spending.history.$get', HISTORY);
      respond(
        'budgets.$get',
        CATEGORIES.map(({ id }) => budget(id, 100, 0)),
      );
      renderPage();

      await table('EUR');
      expect(screen.queryByRole('button', { name: m.budgets_new() })).toBeNull();
    });

    it('keeps the spending when the budgets fail, and offers to set none', async () => {
      router.search = { category: 'cat-food', currency: 'EUR' };
      respond('spending.history.$get', HISTORY);
      fail('budgets.$get', 500, 'internal', m.error_load());
      renderPage();

      expect((await screen.findByRole('alert')).textContent).toBe(m.error_load());
      await table('EUR');
      const offers = screen.getAllByRole<HTMLButtonElement>('button', { name: m.budgets_new() });
      expect(offers.map((offer) => offer.disabled)).toEqual([true]);
    });

    it.each(['spending.history.$get', 'categories.$get'])(
      'shows an alert, not the empty page, when %s fails',
      async (path) => {
        respond('spending.history.$get', HISTORY);
        fail(path, 500, 'internal', m.error_load());
        renderPage();

        expect((await screen.findByRole('alert')).textContent).toBe(m.error_load());
        expect(screen.queryByText(m.spending_empty())).toBeNull();
      },
    );

    it('goes down to the block of a link', async () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      respond('spending.history.$get', HISTORY);
      router.search = { category: 'cat-food', currency: 'COP' };
      renderPage();
      await table('COP');
      expect(scroll).toHaveBeenCalledTimes(1);
    });

    it('sends the old address to the spending page', async () => {
      const { Route } = await import('#/routes/_app/budgets');
      const { beforeLoad } = Route as unknown as { beforeLoad: () => void };
      expect(beforeLoad).toThrow(expect.objectContaining({ to: '/spending' }));
    });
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

  it('draws an empty budget line, and a link to the movements, for a category below zero (#253)', async () => {
    const figures = row('cat-clothes', 'Clothes', -60, 20, [60, 0, 0]);
    respond('spending.history.$get', {
      ...HISTORY,
      currencies: [{ currency: 'EUR', total: figures, categories: [figures] }],
    });
    respond('budgets.$get', [budget('cat-clothes', 50, -60)]);
    renderPage();

    const clothes = within(await table('EUR')).getByRole('row', { name: /^Clothes/ });
    expect(clothes.querySelector<HTMLElement>('.bg-ink')!.style.width).toBe('0%');
    expect(clothes.querySelector('[role="progressbar"], [role="meter"]')).toBeNull();
    expect(within(clothes).getByText(formatMoney(-60, 'EUR')).closest('a')).toBeTruthy();
  });
});
