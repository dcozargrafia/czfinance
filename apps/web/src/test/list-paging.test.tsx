import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import type { Transaction } from '#/features/transactions/transactions-api';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { TransfersPage } from '#/features/transfers/transfers-page';
import type { Transfer } from '#/features/transfers/transfers-api';
import { m } from '#/shared/i18n';
import { invalidateFor } from '#/shared/invalidation';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
vi.mock('#/features/transactions/transaction-detail-dialog', () => ({
  TransactionDetailDialog: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
vi.mock('#/features/accounts/source-select', () => ({ SourceSelect: () => null }));
vi.mock('#/features/transfers/transfer-detail-dialog', () => ({
  TransferDetailDialog: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
vi.mock('#/features/transfers/new-transfer-dialog', () => ({ NewTransferDialog: () => null }));

const router = vi.hoisted(() => ({ search: {} as Record<string, string | undefined>, navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
  useRouter: () => idleRouter,
}));

const movement = (id: string): Transaction => ({
  id,
  type: 'expense',
  amount: 5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  category: { id: 'c1', name: 'Food', system: false },
  title: `Purchase ${id}`,
  description: null,
  installmentMonths: null,
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt: '2026-12-01T10:00:00.000Z',
  excluded: false,
  refund: false,
});

const transfer = (id: string): Transfer => ({
  id,
  type: 'own_same_bank',
  from: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  to: { type: 'product', id: 'p2', name: 'Savings', bankName: 'Openbank', last4: '1444' },
  sentAmount: 5,
  sentCurrency: 'EUR',
  receivedAmount: 5,
  receivedCurrency: 'EUR',
  fee: null,
  fxDifference: null,
  note: `Note ${id}`,
  converted: false,
  fromInbox: false,
  bankCharges: { inbox: 0, lost: 0 },
  recurringTransferId: null,
  reopensDueOn: null,
  sentAt: '2026-12-01T10:00:00.000Z',
  receivedAt: '2026-12-01T10:00:00.000Z',
});

const cursorOf = (args: unknown[]) => (args[0] as { query: { cursor?: string } }).query.cursor;
const askedFrom = (path: string) => calls.filter((call) => call.path.endsWith(path)).map(({ args }) => cursorOf(args));

/** Two pages: the first gives the cursor `next`, the second ends the list. */
function respondPages(path: string, first: unknown[], second: unknown[]) {
  respond(path, { items: first, nextCursor: 'next' }, (args) => cursorOf(args) === undefined);
  respond(path, { items: second, nextCursor: null }, (args) => cursorOf(args) === 'next');
}

function renderPage(page: () => ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}>{page()}</QueryClientProvider>;
  const view = render(tree());
  return { client, rerender: () => view.rerender(tree()) };
}

const seeMore = () => screen.findByRole('button', { name: m.action_see_more() });
const startSelecting = () => fireEvent.click(screen.getByRole('button', { name: m.transactions_select() }));
const tick = (id: string) =>
  screen.getByRole('checkbox', {
    name: new RegExp(`^Purchase ${id}`),
  }) as HTMLInputElement;

describe('lists read page by page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = {};
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('categories.$get', []);
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respondPages('transactions.page.$get', [movement('1'), movement('2')], [movement('3')]);
  });
  afterEach(cleanup);

  it('says that there are more movements, and adds them under the ones on screen, ticks kept', async () => {
    renderPage(() => <TransactionsPage />);
    const more = await seeMore();
    expect(screen.getByText(m.list_more_shown({ count: 2 }))).toBeTruthy();
    startSelecting();
    fireEvent.click(tick('1'));
    fireEvent.click(more);

    expect(await screen.findByText('Purchase 3')).toBeTruthy();
    expect(screen.getByText('Purchase 1')).toBeTruthy();
    expect(tick('1').checked).toBe(true);
    expect(screen.queryByRole('button', { name: m.action_see_more() })).toBeNull();
    expect(askedFrom('transactions.page.$get')).toEqual([undefined, 'next']);
  });

  it('refreshes every loaded page after a write', async () => {
    const { client } = renderPage(() => <TransactionsPage />);
    fireEvent.click(await seeMore());
    await screen.findByText('Purchase 3');

    // A new movement pushes the last row of the first page into the second one.
    respondPages('transactions.page.$get', [movement('new'), movement('1')], [movement('2'), movement('3')]);
    await invalidateFor(client, 'money');

    expect(await screen.findByText('Purchase new')).toBeTruthy();
    expect(screen.getAllByText(/^Purchase /).map((title) => title.firstChild!.textContent)).toEqual(
      ['new', '1', '2', '3'].map((id) => `Purchase ${id}`),
    );
  });

  it('drops the ticks when the filter changes, and goes on selecting (#288)', async () => {
    const { rerender } = renderPage(() => <TransactionsPage />);
    await seeMore();
    startSelecting();
    fireEvent.click(tick('1'));
    expect(screen.getByText(m.selection_count({ count: 1 }))).toBeTruthy();

    router.search = { type: 'expense' };
    rerender();
    await screen.findByText('Purchase 1');

    expect(tick('1').checked).toBe(false);
    expect(screen.getByText(m.transactions_selecting())).toBeTruthy();
  });

  it('keeps the rows on screen when the next page fails, and lets it be asked again', async () => {
    renderPage(() => <TransactionsPage />);
    const more = await seeMore();
    fail('transactions.page.$get', 500, 'internal', 'Broken', (args) => cursorOf(args) === 'next');
    fireEvent.click(more);

    expect((await screen.findByRole('alert')).textContent).toBe('Broken');
    expect(screen.getByText('Purchase 1')).toBeTruthy();
    await waitFor(async () => expect(((await seeMore()) as HTMLButtonElement).disabled).toBe(false));
  });

  describe('with nothing to list (#182)', () => {
    const clear = () => screen.queryByRole('button', { name: m.transactions_clear_filters() });
    beforeEach(() => {
      router.navigate.mockClear();
      respond('transactions.page.$get', { items: [], nextCursor: null });
    });

    it('asks for the first movement only without filters', async () => {
      router.search = { type: 'all', from: '' };
      renderPage(() => <TransactionsPage />);
      expect(await screen.findByText(m.transactions_empty())).toBeTruthy();
      expect(clear()).toBeNull();
    });

    it.each([{ type: 'income' }, { source: 'product:p1' }, { categoryId: 'c1' }, { from: '2026-01-01' }])(
      'says the filters match nothing and removes them: %o',
      async (search) => {
        router.search = search;
        renderPage(() => <TransactionsPage />);
        expect(await screen.findByText(m.transactions_filters_empty())).toBeTruthy();
        expect(screen.queryByText(m.transactions_empty())).toBeNull();

        fireEvent.click(clear()!);
        const [{ search: next }] = router.navigate.mock.calls[0] as [{ search: (previous: object) => object }];
        expect(Object.values(next(search)).filter(Boolean)).toEqual([]);
      },
    );

    it('keeps the words when a search with filters clears them', async () => {
      router.search = { q: 'gym', type: 'income' };
      renderPage(() => <TransactionsPage />);
      expect(await screen.findByText(m.transactions_search_empty())).toBeTruthy();
      fireEvent.click(clear()!);
      const [{ search: next }] = router.navigate.mock.calls[0] as [{ search: (previous: object) => object }];
      expect(next(router.search)).toMatchObject({ q: 'gym', type: undefined });
    });
  });

  it('reaches every transfer too', async () => {
    respondPages('transfers.page.$get', [transfer('1')], [transfer('2')]);
    renderPage(() => <TransfersPage />);
    fireEvent.click(await seeMore());

    expect(await screen.findByText(/Note 2/)).toBeTruthy();
    expect(screen.getByText(/Note 1/)).toBeTruthy();
    expect(askedFrom('transfers.page.$get')).toEqual([undefined, 'next']);
  });
});
