import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import type { Category } from '#/features/categories/categories-api';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));

type Search = Record<string, string | undefined>;
const router = vi.hoisted(() => ({ search: {} as Record<string, string | undefined>, navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
  useRouter: () => idleRouter,
}));

const category = (id: string, name: string, kind: Category['kind'], systemKey: Category['systemKey'] = null) =>
  ({ id, name, kind, systemKey, icon: null, color: null }) as Category;

// What a month's amount on /spending puts in the URL.
const fromSpending = { type: 'expense', categoryId: 'food', from: '2026-12-01', to: '2026-12-31' };

function open(search: Search) {
  router.search = search;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TransactionsPage />
    </QueryClientProvider>,
  );
}

const chip = (label: string) => screen.findByRole('button', { name: m.transactions_remove_filter({ filter: label }) });
const field = () => screen.getByRole('combobox', { name: m.label_category() });

/** The URL after the last filter change. */
function searchAfter(): Search {
  const { search } = router.navigate.mock.lastCall![0] as { search: (previous: Search) => Search };
  return search(router.search);
}

function openList() {
  fireEvent.keyDown(field(), { key: 'Enter' });
  return screen.getAllByRole('option').map((option) => option.textContent);
}

describe('the category filter on Movements', () => {
  beforeEach(() => {
    resetApi();
    router.navigate.mockClear();
    setLocale('en', { reload: false });
    Element.prototype.scrollIntoView = vi.fn();
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('transactions.page.$get', { items: [], nextCursor: null });
    respond('categories.$get', [
      category('food', 'Food', 'expense'),
      category('fees', 'Bank fees', 'expense', 'bank_fees' as Category['systemKey']),
      category('salary', 'Salary', 'income'),
    ]);
  });
  afterEach(cleanup);

  it('names the category in the field and in the chip', async () => {
    open(fromSpending);
    await chip(`${m.label_category()} Food`);
    expect(field().textContent).toBe('Food');
  });

  it('keeps the other filters when the chip or the field removes it', async () => {
    open(fromSpending);
    fireEvent.click(await chip(`${m.label_category()} Food`));
    expect(searchAfter()).toEqual({ ...fromSpending, categoryId: '' });

    router.navigate.mockClear();
    openList();
    fireEvent.keyDown(screen.getByRole('option', { name: m.transactions_all_categories() }), { key: 'Enter' });
    expect(searchAfter()).toEqual({ ...fromSpending, categoryId: '' });
  });

  it('shows a category booked automatically, which /spending links to as well', async () => {
    open({ ...fromSpending, categoryId: 'fees' });
    await chip(`${m.label_category()} Bank fees`);
    expect(field().textContent).toBe('Bank fees');
    expect(calls.find(({ path }) => path.endsWith('categories.$get'))?.args).toEqual([
      { query: { includeSystem: true } },
    ]);
    expect(openList()).toEqual([m.transactions_all_categories(), 'Food', 'Bank fees']);
  });

  it('leaves the automatic categories out of the list while none is the filter', async () => {
    open(fromSpending);
    await chip(`${m.label_category()} Food`);
    expect(openList()).toEqual([m.transactions_all_categories(), 'Food']);
  });

  it('shows a category that no longer exists, and removes it', async () => {
    open({ ...fromSpending, categoryId: 'deleted' });
    const gone = await chip(m.transactions_category_gone());
    expect(field().textContent).toBe(m.transactions_category_gone());
    fireEvent.click(gone);
    expect(searchAfter()).toEqual({ ...fromSpending, categoryId: '' });
  });

  it('offers the categories of the type on screen, and the active one whatever its kind', async () => {
    open({ type: 'income', categoryId: 'food' });
    await chip(`${m.label_category()} Food`);
    expect(openList()).toEqual([m.transactions_all_categories(), 'Food', 'Salary']);
  });
});
