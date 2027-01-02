import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { TransactionRow } from '#/features/transactions/transaction-row';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import type { Transaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const router = vi.hoisted(() => ({ search: {} as Record<string, string | undefined>, navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
  useRouter: () => idleRouter,
}));

const movement = (id: string, over: Partial<Transaction> = {}): Transaction => ({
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
  ...over,
});

const wrap = (ui: ReactNode) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
  >
    <AppUiStrings>{ui}</AppUiStrings>
  </QueryClientProvider>
);

const button = (name: string) => screen.queryByRole('button', { name }) as HTMLButtonElement | null;
const press = (name: string) => fireEvent.click(button(name)!);
const row = (id: string) => screen.getByRole('button', { name: new RegExp(`^Purchase ${id}`) });
const box = (id: string) => screen.getByRole('checkbox', { name: new RegExp(`^Purchase ${id}`) }) as HTMLInputElement;
const bar = () => screen.queryByRole('group', { name: m.selection_label() });
/** What the bar's first live region says: the one that starts, counts and ends. */
const said = () => document.querySelector('[data-slot="selection-bar"] [role="status"]')!.textContent;
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
const isBrowsing = () => {
  expect(screen.queryAllByRole('checkbox')).toEqual([]);
  expect(bar()).toBeNull();
};

async function open() {
  render(wrap(<TransactionsPage />));
  await screen.findByText('Purchase 1');
}

describe('picking movements as a mode of the list (#288)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = {};
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('categories.$get', []);
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('transactions.first-day.$get', { day: '2025-02-20' });
    respond('transactions.page.$get', {
      items: [movement('1'), movement('2'), movement('3', { transferId: 'transfer-1' })],
      nextCursor: null,
    });
  });
  afterEach(cleanup);

  it('opens with no checkbox, and starts at the first row with what to do', async () => {
    await open();
    isBrowsing();
    const region = document.querySelector('[data-slot="selection-bar"] [role="status"]');
    expect(said()).toBe('');

    press(m.transactions_select());
    expect(document.activeElement).toBe(box('1'));
    expect(document.querySelector('[data-slot="selection-bar"] [role="status"]')).toBe(region);
    expect(said()).toBe(m.transactions_selecting());
    for (const name of [m.selection_more(), m.label_category(), m.transactions_excluded_action()]) {
      expect(button(name)!.disabled).toBe(true);
    }
    expect(button(m.selection_clear())).toBeNull();
  });

  it('ticks and unticks with a tap on the row, once per tap, and stays with none ticked', async () => {
    await open();
    press(m.transactions_select());
    fireEvent.click(screen.getByText('Purchase 2'));
    expect(box('2').checked).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(said()).toBe(m.selection_count({ count: 1 }));
    fireEvent.click(screen.getByText('Purchase 2'));
    expect(box('2').checked).toBe(false);
    expect(said()).toBe(m.transactions_selecting());
  });

  it('starts from the detail of a movement, with that one ticked', async () => {
    await open();
    fireEvent.click(row('2'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: m.transactions_select() }));
    await waitFor(() => expect(bar()).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(box('2').checked).toBe(true);
    expect(box('1').checked).toBe(false);
    expect(document.activeElement).toBe(box('2'));
  });

  it('offers it in the detail of a fee too, and nowhere outside this page', async () => {
    await open();
    fireEvent.click(row('3'));
    const fee = within(await screen.findByRole('dialog'));
    expect(fee.getByRole('button', { name: m.transactions_select() })).toBeTruthy();
    cleanup();

    render(wrap(<TransactionRow transaction={movement('1')} />));
    fireEvent.click(row('1'));
    const elsewhere = within(await screen.findByRole('dialog'));
    expect(elsewhere.getByRole('button', { name: m.action_edit() })).toBeTruthy();
    expect(elsewhere.queryByRole('button', { name: m.transactions_select() })).toBeNull();
  });

  it('ends with Cancel at the row used last, and says so', async () => {
    await open();
    press(m.transactions_select());
    fireEvent.click(box('2'));
    button(m.action_cancel())!.focus();
    press(m.action_cancel());
    isBrowsing();
    expect(document.activeElement).toBe(row('2'));
    expect(said()).toBe(m.transactions_select_ended());

    press(m.transactions_select());
    expect(box('2').checked).toBe(false);
  });

  it('ends with Escape from a row or from the bar, but not with the one of a dialog', async () => {
    await open();
    press(m.transactions_select());
    escape();
    isBrowsing();
    expect(document.activeElement).toBe(row('1'));

    press(m.transactions_select());
    fireEvent.click(box('2'));
    press(m.selection_more());
    await screen.findByRole('dialog');
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(box('2').checked).toBe(true);

    button(m.selection_more())!.focus();
    escape();
    isBrowsing();
    expect(document.activeElement).toBe(row('2'));
  });

  it('leaves the Escape of the search to the search', async () => {
    await open();
    press(m.transactions_select());
    screen.getByRole('searchbox').focus();
    escape();
    expect(bar()).toBeTruthy();
  });

  it('ends once an action is saved; a refused one keeps the ticks and says why', async () => {
    fail('transactions.exclusion.$post', 500, 'internal', 'Broken');
    await open();
    press(m.transactions_select());
    fireEvent.click(box('2'));
    press(m.transactions_excluded_action());
    expect((await screen.findByRole('alert')).textContent).toBe('Broken');
    expect(box('2').checked).toBe(true);

    // The error goes with the mode it belongs to.
    press(m.action_cancel());
    press(m.transactions_select());
    expect(screen.queryByRole('alert')).toBeNull();

    respond('transactions.exclusion.$post', { updated: 1 });
    fireEvent.click(box('2'));
    button(m.transactions_excluded_action())!.focus();
    press(m.transactions_excluded_action());
    await waitFor(isBrowsing);
    expect(calls.filter(({ path }) => path.endsWith('exclusion.$post'))).toHaveLength(2);
    expect(document.activeElement).toBe(row('2'));
  });

  it('names the checkbox with the whole row, in order', async () => {
    const charge = movement('1', {
      title: 'Flight',
      amount: 100,
      currency: 'USD',
      primaryAmount: 90,
      primaryCurrency: 'EUR',
      installmentMonths: 3,
      monthShare: { installment: 2, amount: 30 },
      excluded: true,
    });
    respond('transactions.page.$get', { items: [charge], nextCursor: null });
    render(wrap(<TransactionsPage />));
    await screen.findByText('Flight');
    press(m.transactions_select());
    const parts = [
      'Flight',
      'Openbank',
      m.label_expense(),
      formatSignedAmount('expense', 30, 'EUR'),
      m.transactions_excluded_sr(),
      'Food',
      'Main',
      formatMoney(100, 'USD'),
      m.transactions_month_share({ number: 2, months: 3, amount: formatMoney(90, 'EUR') }),
    ];
    const name = new RegExp(parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'));
    expect(screen.getByRole('checkbox', { name })).toBeTruthy();
  });

  it('has no way in with an empty list', async () => {
    respond('transactions.page.$get', { items: [], nextCursor: null });
    render(wrap(<TransactionsPage />));
    await screen.findByText(m.transactions_empty());
    expect(button(m.transactions_select())).toBeNull();
  });
});
