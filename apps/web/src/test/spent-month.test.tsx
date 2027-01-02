import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
// The dialog loads it lazily: read here, it is ready when the test opens it.
import '#/features/transactions/new-transaction-form';
import type { Transaction } from '#/features/transactions/transactions-api';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { m } from '#/shared/i18n';
import { invalidateFor } from '#/shared/invalidation';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/accounts/source-select', () => ({ SourceSelect: () => null }));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));

const router = vi.hoisted(() => ({
  search: {} as Record<string, string | undefined>,
  navigate: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
  useRouter: () => idleRouter,
}));

const sofa: Transaction = {
  id: 't1',
  type: 'expense',
  amount: 100,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  category: { id: 'c1', name: 'Home', system: false },
  title: 'Sofa',
  description: null,
  installmentMonths: 6,
  monthShare: { amount: 16.66, installment: 3 },
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt: '2026-10-20T10:00:00.000Z',
  excluded: false,
  refund: false,
};

/** The account of the purchase, which the edit form needs. */
const ACCOUNTS = {
  banks: [
    {
      id: 'b1',
      name: 'Openbank',
      accounts: [
        {
          id: 'a1',
          name: 'Account',
          last4: '1332',
          products: [{ id: 'p1', type: 'checking', name: 'Main', currency: 'EUR', cards: [], pockets: [] }],
        },
      ],
    },
  ],
  cashWallets: [],
};

const MONTH = { type: 'expense', categoryId: 'c1', spentMonth: '2026-12', spentCurrency: 'EUR' };
const spentLabel = () => m.transactions_spent_month({ month: 'December 2026', currency: 'EUR' });
const removeMonth = () => screen.getByRole('button', { name: m.transactions_remove_filter({ filter: spentLabel() }) });
const listCalls = () => calls.filter((call) => call.path.endsWith('transactions.page.$get'));

/** The URL after the last filter change, as the page's reducer writes it. */
function nextSearch() {
  const { search } = router.navigate.mock.lastCall![0] as { search: (previous: object) => object };
  return JSON.parse(JSON.stringify(search(router.search))) as Record<string, string>;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransactionsPage />
      </AppUiStrings>
    </QueryClientProvider>,
  );
  return client;
}

describe('the movements behind a month of the spending page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = { ...MONTH };
    router.navigate.mockReset();
    respond('accounts.$get', ACCOUNTS);
    respond('categories.$get', []);
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('settings.$get', { settings: { currencies: ['EUR'] } });
    respond('transactions.page.$get', { items: [sofa], nextCursor: null });
  });
  afterEach(cleanup);

  it('asks for that month and shows what each movement weighs on it, with the whole purchase below', async () => {
    renderPage();
    const row = (await screen.findByText('Sofa')).closest('li')!;

    expect(row.textContent).toContain('−€16.66');
    expect(row.textContent).toContain(m.transactions_month_share({ number: 3, months: 6, amount: '€100' }));
    const { query } = listCalls()[0]!.args[0] as { query: Record<string, unknown> };
    expect(query).toMatchObject({ spentMonth: '2026-12', spentCurrency: 'EUR', type: 'expense', categoryId: 'c1' });
    expect(query.from).toBeUndefined();
    expect(query.to).toBeUndefined();
  });

  it('opens the movement with its whole amount and how it is split', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('Sofa'));
    const detail = await screen.findByRole('dialog');

    expect(within(detail).getByText(/−€100/)).toBeTruthy();
    const span = m.transaction_installments_span({ months: 6, from: 'October 2026', to: 'March 2027' });
    const each = m.transaction_installments_uneven({ first: '€16.70', later: '€16.66' });
    expect(within(detail).getByText(`${span} ${each}`)).toBeTruthy();
  });

  it('edits the whole purchase: the share is never saved as its amount', async () => {
    respond('transactions.:id.$patch', {});
    renderPage();
    fireEvent.click(await screen.findByText('Sofa'));
    fireEvent.click(await screen.findByRole('button', { name: m.action_edit() }));
    const amount = (await screen.findByLabelText(m.label_amount())) as HTMLInputElement;
    fireEvent.submit(amount.closest('form')!);

    const patched = () => calls.find((call) => call.path.endsWith('transactions.:id.$patch'));
    await waitFor(() => expect(patched()).toBeTruthy());
    const { json } = patched()!.args[0] as { json: Record<string, unknown> };
    // An edit sends only what changed, or the whole purchase: never the month's part.
    expect(json.amount ?? 100).toBe(100);
    expect(Number(amount.value.replace(',', '.'))).toBe(100);
  });

  it('leaves the month alone when its chip goes, and every filter when they are removed', async () => {
    respond('transactions.page.$get', { items: [], nextCursor: null });
    renderPage();
    fireEvent.click(removeMonth());
    expect(nextSearch()).toEqual({ type: 'expense', categoryId: 'c1' });

    fireEvent.click(await screen.findByRole('button', { name: m.transactions_clear_filters() }));
    expect(nextSearch()).toEqual({});
  });

  it('leaves the month when a date or another type is chosen, and keeps it with the rest', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(m.label_date_from()), { target: { value: '2026-10-01' } });
    expect(nextSearch()).toEqual({ type: 'expense', categoryId: 'c1', from: '2026-10-01' });

    fireEvent.click(screen.getByRole('radio', { name: m.label_income() }));
    expect(nextSearch()).toEqual({ type: 'income', categoryId: 'c1' });

    fireEvent.change(screen.getByLabelText(m.transactions_search()), { target: { value: 'sofa' } });
    await waitFor(() => expect(nextSearch()).toEqual({ ...MONTH, q: 'sofa' }));
  });

  it('is read again after a write, like any list of movements', async () => {
    const client = renderPage();
    await screen.findByText('Sofa');
    respond('transactions.page.$get', { items: [], nextCursor: null });
    await invalidateFor(client, 'money');

    await waitFor(() => expect(screen.queryByText('Sofa')).toBeNull());
    expect(listCalls()).toHaveLength(2);
  });
});
