import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));

const router = vi.hoisted(() => ({
  search: {} as { month?: string },
  navigate: vi.fn(),
}));

// The router turns the search object into the href; the row links are what this suite observes.
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
  }: {
    children?: ReactNode;
    to: string;
    search?: Record<string, string | undefined>;
  }) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(search ?? {})) {
      if (value !== undefined) query.set(key, value);
    }
    const params = query.toString();
    return <a href={params ? `${to}?${params}` : to}>{children}</a>;
  },
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
}));

const SPENDING = {
  month: '2026-11',
  previousMonth: '2026-10',
  currencies: [
    {
      currency: 'EUR',
      total: 300,
      previousTotal: 250,
      categories: [
        { categoryId: 'cat-food', name: 'Food', icon: 'utensils', color: 'moss', amount: 200, previousAmount: 100 },
        { categoryId: 'cat-home', name: 'Home', icon: 'house', color: 'ocean', amount: 100, previousAmount: 150 },
      ],
    },
    {
      currency: 'COP',
      total: 1000,
      previousTotal: 0,
      categories: [
        { categoryId: 'cat-travel', name: 'Travel', icon: 'plane', color: 'sand', amount: 1000, previousAmount: 0 },
      ],
    },
  ],
};

const NOVEMBER = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date('2026-11-01T12:00'));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CategorySpendingPage />
    </QueryClientProvider>,
  );
}

describe('spending by category page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = { month: '2026-11' };
    router.navigate.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders each currency with its categories, amounts, shares and changes (S2, S5, S7)', async () => {
    respond('spending.by-category.$get', SPENDING);
    renderPage();

    const food = (await screen.findByText('Food')).closest('li')!;
    expect(food.textContent).toContain(formatMoney(200, 'EUR'));
    expect(food.textContent).toContain(m.spending_share({ percent: 67 }));
    expect(food.textContent).toContain(m.spending_change_up({ percent: 100, period: 'Oct' }));

    const home = screen.getByText('Home').closest('li')!;
    expect(home.textContent).toContain(formatMoney(100, 'EUR'));
    expect(home.textContent).toContain(m.spending_share({ percent: 33 }));
    expect(home.textContent).toContain(m.spending_change_down({ percent: 33, period: 'Oct' }));

    const travel = screen.getByText('Travel').closest('li')!;
    expect(travel.textContent).toContain(formatMoney(1000, 'COP'));
    expect(travel.textContent).toContain(m.spending_share({ percent: 100 }));
    expect(travel.textContent).toContain(m.spending_change_new());

    expect(screen.getByRole('heading', { level: 2, name: 'EUR' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'COP' })).toBeTruthy();
  });

  it('shows the empty state for a month without spending, not an alert (S15)', async () => {
    respond('spending.by-category.$get', { month: '2026-11', previousMonth: '2026-10', currencies: [] });
    renderPage();

    expect(await screen.findByText(m.spending_empty({ month: NOVEMBER }))).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('links each row to the transactions filtered by category, expenses and the whole month (S14)', async () => {
    respond('spending.by-category.$get', SPENDING);
    renderPage();

    const food = (await screen.findByText('Food')).closest('li')!;
    const link = within(food).getByRole('link');
    expect(link.textContent).toContain('Food');
    expect(link.textContent).toContain(formatMoney(200, 'EUR'));
    const href = new URL(link.getAttribute('href')!, 'http://localhost');
    expect(href.pathname).toBe('/transactions');
    expect(href.searchParams.get('type')).toBe('expense');
    expect(href.searchParams.get('categoryId')).toBe('cat-food');
    expect(href.searchParams.get('from')).toBe('2026-11-01');
    expect(href.searchParams.get('to')).toBe('2026-11-30');
  });

  it('disables the next month on the current month (S4)', () => {
    const currentMonth = today().slice(0, 7);
    respond('spending.by-category.$get', { month: currentMonth, previousMonth: currentMonth, currencies: [] });
    router.search = {};
    renderPage();

    expect(screen.getByRole('button', { name: m.spending_next_month() }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: m.spending_previous_month() }).hasAttribute('disabled')).toBe(false);
  });
});
