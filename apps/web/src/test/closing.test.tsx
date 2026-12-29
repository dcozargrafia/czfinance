import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { useOpenSources, useSources } from '#/features/accounts/sources';
import { AccountsPage } from '#/features/balances/accounts-page';
import { SourcePage } from '#/features/balances/source-page';
import { CloseSourceDialog } from '#/features/closing/close-source-dialog';
import TransactionForm from '#/features/transactions/new-transaction-form';
import { TransactionRow } from '#/features/transactions/transaction-row';
import type { Transaction } from '#/features/transactions/transactions-api';
import { TransferForm } from '#/features/transfers/new-transfer-dialog';
import type { Transfer } from '#/features/transfers/transfers-api';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock('#/features/accounts/bank-connections-section', () => ({ BankConnectionsSection: () => null }));
vi.mock('#/features/balances/balance-chart', () => ({ BalanceChart: () => null }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params }: { children?: ReactNode; to: string; params?: Record<string, string> }) => (
    <a href={to.replace(/\$(\w+)/g, (_, key: string) => params?.[key] ?? key)}>{children}</a>
  ),
  useSearch: () => ({}),
  useNavigate: () => navigate,
}));

const CLOSED_AT = '2026-11-03T15:00:00.000Z';
const card = (id: string, name: string, closedAt: string | null) => ({
  id,
  kind: 'credit',
  name,
  last4: null,
  brand: null,
  color: 'ink',
  creditLimit: null,
  closedAt,
});
const product = (id: string, name: string, closedAt: string | null, rest = {}) => ({
  id,
  type: 'savings',
  name,
  currency: 'EUR',
  annualRateBps: null,
  parentProductId: null,
  yieldPayout: null,
  closedAt,
  pockets: [] as unknown[],
  cards: [] as unknown[],
  ...rest,
});
const TREE = {
  banks: [
    {
      id: 'bank-1',
      name: 'Openbank',
      accounts: [
        {
          id: 'account-1',
          name: 'Main',
          last4: null,
          products: [product('open', 'Daily', null, { cards: [card('lost', 'Lost card', CLOSED_AT)] })],
        },
      ],
    },
    {
      id: 'bank-2',
      name: 'Oldbank',
      accounts: [
        {
          id: 'account-2',
          name: 'Old',
          last4: null,
          products: [product('closed', 'Forgotten', CLOSED_AT, { cards: [card('with-it', 'Old Visa', CLOSED_AT)] })],
        },
      ],
    },
  ],
  cashWallets: [{ id: 'wallet', name: 'Pocket money', currency: 'EUR', closedAt: null }],
};
const balance = (id: string, name: string, closedAt: string | null) => ({
  ref: { type: 'product', id },
  name,
  bankName: 'Bank',
  currency: 'EUR',
  balance: 0,
  annualRateBps: null,
  estimatedYield: null,
  yieldPayout: null,
  closedAt,
});
const BALANCES = {
  accounts: [balance('open', 'Daily', null), balance('closed', 'Forgotten', CLOSED_AT)],
  creditCards: [],
  inTransit: [],
};
const STATE = {
  closedAt: null,
  blockers: [],
  closesCards: [],
  hasHistory: true,
  children: [],
  deletable: false,
  emptiesBank: null,
};

function show(ui: ReactElement, tree: unknown = TREE, answers = () => {}) {
  respond('accounts.$get', tree);
  respond('balances.$get', BALANCES);
  for (const list of [
    'transactions',
    'transactions.summary',
    'documents',
    'recurring-expenses',
    'bank-sync.connections',
  ])
    respond(`${list}.$get`, []);
  respond('categories.$get', [{ id: 'food', name: 'Food', kind: 'expense', icon: null, color: null }]);
  answers();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>{ui}</AppUiStrings>
    </QueryClientProvider>,
  );
}
const sent = (path: string) => calls.find((call) => call.path.endsWith(path))?.args[0];
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  resetApi();
  setLocale('en', { reload: false });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the closed section of the accounts page', () => {
  it('lists closed accounts with their cards, a card closed alone, and only those', async () => {
    show(<AccountsPage />);
    const section = (await screen.findByText(m.closing_section())).closest('section')!;
    const names = within(section)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(names).toEqual(['/accounts/card/lost', '/accounts/product/closed', '/accounts/card/with-it']);
    // The card closed with its account reopens with it.
    expect(within(section).getAllByRole('button')).toHaveLength(2);

    const byBank = screen.getByText(m.accounts_by_bank()).closest('section')!;
    expect(within(byBank).queryByText('Forgotten')).toBeNull();
    expect(within(byBank).queryByText('Oldbank')).toBeNull();
    expect(within(byBank).queryByText('Lost card')).toBeNull();
    expect(within(byBank).getByText('Daily')).toBeTruthy();

    fireEvent.click(button(m.closing_reopen_named({ name: 'Forgotten' })));
    await waitFor(() => expect(sent('reopen.$post')).toEqual({ param: { type: 'product', id: 'closed' } }));
  });

  it('is not there while nothing is closed', async () => {
    show(<AccountsPage />, { banks: [], cashWallets: TREE.cashWallets });
    await screen.findByText('Pocket money');
    expect(screen.queryByText(m.closing_section())).toBeNull();
  });
});

describe('the close or delete dialog', () => {
  const open = (state: object) => {
    respond('closing.:type.:id.$get', { ...STATE, ...state });
    show(<CloseSourceDialog source={{ type: 'product', id: 'open' }} name="Daily" />);
    fireEvent.click(button(m.closing_title()));
  };

  it('says every reason at once, each with the screen that settles it, and offers no close', async () => {
    open({
      blockers: [
        { reason: 'balance', amount: 10.5, currency: 'EUR' },
        { reason: 'debt', card: { id: 'c', name: 'Visa' }, amount: 5, currency: 'USD' },
        { reason: 'in_transit', count: 1 },
        { reason: 'future', count: 2 },
        { reason: 'recurring', names: ['Gym', 'Rent'] },
        { reason: 'pockets', pockets: [{ id: 'p', name: 'Trips' }] },
        { reason: 'bank_link' },
      ],
    });
    await screen.findByText(m.closing_blocked());
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('span')!.textContent)).toEqual([
      m.closing_blocker_balance({ amount: formatMoney(10.5, 'EUR') }),
      m.closing_blocker_debt({ card: 'Visa', amount: formatMoney(5, 'USD') }),
      m.closing_blocker_in_transit({ count: 1 }),
      m.closing_blocker_future({ count: 2 }),
      m.closing_blocker_recurring({ names: 'Gym, Rent' }),
      m.closing_blocker_pocket({ name: 'Trips' }),
      m.closing_blocker_bank_link(),
    ]);
    expect(rows.map((row) => within(row).getByRole('link').getAttribute('href'))).toEqual([
      '/transfers',
      '/transfers',
      '/transfers',
      '/transactions',
      '/recurring',
      '/accounts/product/p',
      '/accounts',
    ]);
    expect(screen.queryByRole('button', { name: m.closing_close_account() })).toBeNull();
    expect(screen.queryByRole('button', { name: m.action_delete() })).toBeNull();
  });

  it('names the cards that close with it, and closes', async () => {
    open({ closesCards: [{ id: 'c', name: 'Visa' }] });
    expect(await screen.findByText(m.closing_with_cards({ names: 'Visa' }))).toBeTruthy();
    fireEvent.click(button(m.closing_close_account()));
    await waitFor(() => expect(sent('close.$post')).toEqual({ param: { type: 'product', id: 'open' } }));
  });

  it('deletes only without history, and says when the bank goes too', async () => {
    open({ hasHistory: false, deletable: true, emptiesBank: 'Openbank' });
    expect(await screen.findByText(new RegExp(m.closing_delete_bank({ bank: 'Openbank' })))).toBeTruthy();
    fireEvent.click(button(m.action_delete()));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/accounts' }));
    expect(sent('closing.:type.:id.$delete')).toEqual({ param: { type: 'product', id: 'open' } });
  });

  it('asks to delete its cards first', async () => {
    open({ hasHistory: false, children: [{ id: 'c', name: 'Visa' }] });
    expect(await screen.findByText(m.closing_delete_children({ names: 'Visa' }))).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.action_delete() })).toBeNull();
  });
});

describe('the page of a closed source', () => {
  it('says since when, reopens, and moves no money', async () => {
    show(<SourcePage type="product" id="closed" />);
    expect(await screen.findByText(m.closing_page_note())).toBeTruthy();
    expect(button(m.closing_reopen_named({ name: 'Forgotten' }))).toBeTruthy();
    for (const action of [m.accounts_adjust_title(), m.closing_title(), m.source_cost_add()])
      expect(screen.queryByRole('button', { name: action })).toBeNull();
  });

  it('sends a card whose account is closed to that account', async () => {
    show(<SourcePage type="card" id="with-it" />, {
      ...TREE,
      banks: [
        TREE.banks[0],
        {
          ...TREE.banks[1],
          accounts: [
            {
              id: 'account-2',
              products: [
                product('closed', 'Forgotten', CLOSED_AT, {
                  cards: [{ ...card('with-it', 'Old debit', CLOSED_AT), kind: 'debit' }],
                }),
              ],
            },
          ],
        },
      ],
    });
    const link = await screen.findByText(new RegExp(m.closing_reopen_parent({ name: 'Forgotten' })));
    expect(link.getAttribute('href')).toBe('/accounts/product/closed');
    expect(screen.queryByRole('button', { name: /Reopen/ })).toBeNull();
  });
});

describe('sources in the forms', () => {
  function Names() {
    const all = useSources().sources;
    const open = useOpenSources().sources;
    return (
      <>
        <p data-testid="all">{all.map((source) => source.key).join(' ')}</p>
        <p data-testid="open">{open.map((source) => `${source.key}=${source.balance}`).join(' ')}</p>
      </>
    );
  }

  it('offers only open ones, while a filter keeps them all', async () => {
    show(<Names />);
    await waitFor(() =>
      expect(screen.getByTestId('all').textContent).toBe(
        'product:open card:lost product:closed card:with-it cash_wallet:wallet',
      ),
    );
    await waitFor(() => expect(screen.getByTestId('open').textContent).toBe('product:open=0 cash_wallet:wallet=0'));
  });

  it('does not know a balance that did not load, and never says 0', async () => {
    show(<Names />, TREE, () => fail('balances.$get', 500, 'internal', 'Down'));
    await waitFor(() => expect(screen.getByTestId('open').textContent).toMatch(/product:open=/));
    expect(screen.getByTestId('open').textContent).toBe('product:open=null cash_wallet:wallet=null');
  });

  const MOVEMENT = {
    id: 'movement',
    type: 'expense',
    amount: 20,
    currency: 'EUR',
    primaryAmount: null,
    primaryCurrency: null,
    source: { type: 'product', id: 'closed', name: 'Forgotten', bankName: 'Oldbank' },
    category: { id: 'food', name: 'Food', icon: null, color: null, system: false },
    title: 'Dinner',
    description: null,
    occurredAt: '2026-10-05T17:00:00.000Z',
    excluded: false,
    installmentMonths: null,
    transferId: null,
    recurringExpenseId: null,
  } as unknown as Transaction;

  it('locks the money of a movement on a closed account, and sends only its labels', async () => {
    show(<TransactionForm transaction={MOVEMENT} close={vi.fn()} />);
    await screen.findByText(m.transactions_closed_source());
    expect((screen.getByLabelText(m.label_amount()) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(m.label_date()) as HTMLInputElement).disabled).toBe(true);
    const title = screen.getByLabelText(new RegExp(m.label_title()));
    fireEvent.change(title, { target: { value: 'Lunch' } });
    fireEvent.submit(title.closest('form')!);
    await waitFor(() => expect(sent('transactions.:id.$patch')).toBeTruthy());
    const { json } = sent('transactions.:id.$patch') as { json: Record<string, unknown> };
    expect(json.title).toBe('Lunch');
    for (const field of ['amount', 'source', 'type', 'currency', 'occurredAt']) expect(field in json).toBe(false);
  });

  it('offers no delete nor conversion for that movement', async () => {
    show(<TransactionRow transaction={MOVEMENT} />);
    fireEvent.click(screen.getByRole('button'));
    await screen.findByText(m.transactions_closed_source());
    expect(screen.queryByRole('button', { name: m.action_delete() })).toBeNull();
    expect(screen.queryByRole('button', { name: m.transactions_convert() })).toBeNull();
    expect(button(m.action_edit())).toBeTruthy();
  });

  it('sends only the note of a transfer with one side closed', async () => {
    const transfer = {
      id: 'transfer',
      from: { type: 'product', id: 'closed' },
      to: { type: 'product', id: 'open' },
      sentAmount: 10,
      sentCurrency: 'EUR',
      receivedAmount: 10,
      receivedCurrency: 'EUR',
      fee: null,
      note: null,
      sentAt: '2026-10-05T17:00:00.000Z',
      receivedAt: '2026-10-05T17:00:00.000Z',
    } as unknown as Transfer;
    show(<TransferForm transfer={transfer} close={vi.fn()} />);
    await screen.findByText(m.transfers_closed_source());
    const note = screen.getByLabelText(new RegExp(m.label_note()));
    fireEvent.change(note, { target: { value: 'Moved' } });
    fireEvent.submit(note.closest('form')!);
    await waitFor(() => expect(sent('transfers.:id.$patch')).toBeTruthy());
    expect((sent('transfers.:id.$patch') as { json: unknown }).json).toEqual({ note: 'Moved' });
  });
});
