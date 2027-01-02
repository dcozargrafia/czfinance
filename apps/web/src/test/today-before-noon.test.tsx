import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import TransactionForm from '#/features/transactions/new-transaction-form';
import type { Transaction } from '#/features/transactions/transactions-api';
import { TransferForm } from '#/features/transfers/new-transfer-dialog';
import { m } from '#/shared/i18n';
import { resetTimeZoneForTests, setUserTimeZone } from '#/shared/time-zone';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));

const product = (id: string, name: string) => ({
  id,
  type: 'checking',
  name,
  currency: 'EUR',
  annualRateBps: null,
  parentProductId: null,
  yieldPayout: null,
  cards: [],
  pockets: [],
});

const TREE = {
  banks: [
    {
      id: 'bank-1',
      name: 'Openbank',
      accounts: [
        { id: 'account-1', name: 'Cuenta', last4: '1332', products: [product('p1', 'Main'), product('p2', 'Savings')] },
      ],
    },
  ],
  cashWallets: [],
};

const movement = (occurredAt: string): Transaction => ({
  id: 't1',
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  category: { id: 'c1', name: 'Food', system: false },
  title: null,
  description: null,
  installmentMonths: null,
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt,
  excluded: false,
  refund: false,
});

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** The JSON body of the call to `path`, once the form has sent it. */
async function sentTo(path: string) {
  const find = () => calls.find((entry) => entry.path.endsWith(path));
  await waitFor(() => expect(find()).toBeTruthy());
  return (find()!.args[0] as { json: Record<string, unknown> }).json;
}

async function saveTransfer(day?: string) {
  wrap(
    <TransferForm
      close={() => {}}
      defaultFrom={{ type: 'product', id: 'p1' }}
      defaultTo={{ type: 'product', id: 'p2' }}
    />,
  );
  const date = await screen.findByLabelText(m.label_date());
  if (day) fireEvent.change(date, { target: { value: day } });
  fireEvent.submit(date.closest('form')!);
  return sentTo('transfers.$post');
}

async function saveEdit(day?: string) {
  wrap(<TransactionForm close={() => {}} transaction={movement('2026-12-01T10:00:00.000Z')} />);
  const date = await screen.findByLabelText(m.label_date());
  if (day) fireEvent.change(date, { target: { value: day } });
  fireEvent.submit(date.closest('form')!);
  return sentTo('transactions.:id.$patch');
}

// Auckland is already on the next calendar day at that instant, so a day read in UTC would fail.
describe.each([
  { zone: 'America/Bogota', now: '2026-12-27T13:30:00.000Z', today: '2026-12-27', noonOfThe20th: '2026-12-20T17:00' },
  { zone: 'Pacific/Auckland', now: '2026-12-26T19:30:00.000Z', today: '2026-12-27', noonOfThe20th: '2026-12-19T23:00' },
])('dating a movement at 08:30 in $zone', ({ zone, now, today, noonOfThe20th }) => {
  beforeEach(() => {
    // Only the date is fixed: Testing Library waits on the real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    setUserTimeZone(zone);
    setLocale('en', { reload: false });
    resetApi();
    respond('accounts.$get', TREE);
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('categories.$get', []);
    respond('settings.$get', { settings: { currencies: ['EUR'] } });
  });
  afterEach(() => {
    cleanup();
    resetTimeZoneForTests();
    vi.useRealTimers();
  });

  it('sends a transfer dated today at the current time, so it counts at once', async () => {
    expect((await saveTransfer()).sentAt).toBe(now);
  });

  it('sends a transfer dated another day at noon of that day', async () => {
    expect((await saveTransfer('2026-12-20')).sentAt).toBe(`${noonOfThe20th}:00.000Z`);
  });

  it('sends a movement moved to today at the current time, so it counts at once', async () => {
    expect((await saveEdit(today)).occurredAt).toBe(now);
  });

  it('sends a movement moved to another day at noon of that day', async () => {
    expect((await saveEdit('2026-12-20')).occurredAt).toBe(`${noonOfThe20th}:00.000Z`);
  });

  it('sends no date when an edit leaves the day alone, so the movement keeps its time', async () => {
    expect((await saveEdit()).occurredAt).toBeUndefined();
  });
});
