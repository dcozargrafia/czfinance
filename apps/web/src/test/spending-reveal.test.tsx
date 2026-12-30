import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { CategorySpendingPage } from '#/features/spending/category-spending-page';
import type { SpendingSearch } from '#/features/spending/spending-search';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/spending/spending-history-chart', () => ({
  SpendingHistoryChart: ({ title, currency }: { title: string; currency: string }) => (
    <p data-testid={`chart-${currency}`}>{title}</p>
  ),
}));
// The search is a small store here, so choosing a category renders it as the router would.
const router = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    search: {} as SpendingSearch,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    navigate: ({ search }: { search: SpendingSearch }) => {
      router.search = search;
      listeners.forEach((listener) => listener());
    },
  };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => useSyncExternalStore(router.subscribe, () => router.search),
  useNavigate: () => router.navigate,
}));

const figures = { amount: 10, average: 20, earlierAmounts: [20] };
const row = (categoryId: string, name: string) => ({ categoryId, name, icon: null, color: null, ...figures });
const HISTORY = {
  month: '2026-12',
  earlierMonths: ['2026-11'],
  currencies: ['EUR', 'COP'].map((currency) => ({
    currency,
    total: figures,
    categories: [row('cat-food', 'Food'), row('cat-gifts', 'Gifts')],
  })),
};

const table = (currency: string) => screen.findByRole('table', { name: m.spending_table_label({ currency }) });
const choose = async (currency: string, name: string) => {
  const button = within(await table(currency)).getByRole('button', { name });
  button.focus();
  fireEvent.click(button);
  return button;
};

describe('choosing a category (#246)', () => {
  const scrollBy = vi.fn();
  /** Only layout is faked: a 390x844 phone whose charts are 600 px above the page's top edge (65). */
  const onScreen = ({ phone = true, reducedMotion = false, detailTop = -535 } = {}) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('motion') ? reducedMotion : phone,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const isPage = this.hasAttribute('data-page-scroll');
      const isRow = this.tagName === 'BUTTON';
      const top = isPage ? 65 : isRow ? 900 : detailTop;
      return { top, bottom: isPage ? 779 : top + (isRow ? 44 : 575) } as DOMRect;
    });
  };
  const renderPage = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AppUiStrings>
          <div data-page-scroll>
            <CategorySpendingPage />
          </div>
        </AppUiStrings>
      </QueryClientProvider>,
    );

  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('budgets.$get', []);
    respond('categories.$get', []);
    respond('spending.history.$get', HISTORY);
    router.search = {};
    Element.prototype.scrollBy = scrollBy;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    scrollBy.mockReset();
  });

  it('goes up to its chart once it shows the category, and leaves the focus on the row', async () => {
    onScreen();
    renderPage();
    scrollBy.mockImplementation(() => expect(screen.getByTestId('chart-COP').textContent).toBe('Gifts'));

    const button = await choose('COP', 'Gifts');
    await waitFor(() => expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -616, behavior: 'smooth' }));
    expect(document.activeElement).toBe(button);
  });

  it('keeps the choice and goes up again when the same row is tapped again', async () => {
    onScreen({ reducedMotion: true });
    router.search = { category: 'cat-gifts', currency: 'EUR' };
    renderPage();
    await table('EUR');
    expect(scrollBy).not.toHaveBeenCalled();

    await choose('EUR', 'Gifts');
    expect(router.search.category).toBe('cat-gifts');
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -616, behavior: 'instant' });
  });

  it('goes up to the chart of everything for the total', async () => {
    onScreen();
    router.search = { category: 'cat-gifts', currency: 'EUR' };
    renderPage();
    await choose('EUR', m.spending_total());
    expect(screen.getByTestId('chart-EUR').textContent).toBe(m.spending_everything());
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('does not move a wide screen that already shows the chart', async () => {
    onScreen({ phone: false, detailTop: -200 });
    renderPage();
    await choose('EUR', 'Gifts');
    expect(screen.getByTestId('chart-EUR').textContent).toBe('Gifts');
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('goes back to the chosen row, with the focus on it', async () => {
    onScreen();
    router.search = { category: 'cat-gifts', currency: 'EUR' };
    renderPage();
    const chosen = within(await table('EUR')).getByRole('button', { name: 'Gifts' });

    fireEvent.click(screen.getByRole('button', { name: m.spending_back_to_list() }));
    expect(document.activeElement).toBe(chosen);
    // The middle of the row (922) ends in the middle of the page (422).
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 500, behavior: 'smooth' });
  });
});
