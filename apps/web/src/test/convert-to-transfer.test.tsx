import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransactionDetailDialog } from '#/features/transactions/transaction-detail-dialog';
import type { Transaction } from '#/features/transactions/transactions-api';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix dialogs need a browser; the flow under test is what each dialog carries, so both render inline.
vi.mock('@dqfinance/ui/dialog', () => ({
  Dialog: ({ children }: { children: ReactNode }) => <>{children}</>,
  DialogTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ children, trigger }: { children: (close: () => void) => ReactNode; trigger: ReactNode }) => (
    <>
      {trigger}
      {children(() => {})}
    </>
  ),
}));
// The source picker is a Select, which also needs a browser; a native one carries the choice the same way.
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({
    id,
    label,
    options,
    value,
    onChange,
  }: {
    id: string;
    label: string;
    options: { key: string; label: string; currency: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="" />
        {options.map((option) => (
          <option key={option.key} value={option.key}>{`${option.label} · ${option.currency}`}</option>
        ))}
      </select>
    </label>
  ),
}));

/** One bank, one account, two products: the movement left the first and arrives at the second. */
const TREE = {
  banks: [
    {
      id: 'b1',
      name: 'Openbank',
      accounts: [
        {
          id: 'a1',
          name: 'Cuenta',
          last4: '1332',
          products: [
            {
              id: 'p1',
              type: 'checking',
              name: 'Origen',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [],
              pockets: [],
            },
            {
              id: 'p2',
              type: 'savings',
              name: 'Destino',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [],
              pockets: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

const BALANCES = { accounts: [], creditCards: [], inTransit: [], netWorth: [] };

const movement: Transaction = {
  id: 't1',
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Origen', bankName: 'Openbank', last4: '1332' },
  category: { id: 'c1', name: 'Comida', system: false },
  title: 'Compra',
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
};

function renderMovement() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TransactionDetailDialog transaction={movement} trigger={<button type="button">Compra</button>} />
    </QueryClientProvider>,
  );
  return client;
}

const countOf = (path: string) => calls.filter((entry) => entry.path.endsWith(path)).length;

describe('converting a movement into a transfer', () => {
  beforeEach(() => {
    resetApi();
    respond('accounts.$get', TREE);
    respond('balances.$get', BALANCES);
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('posts the movement and the chosen other side, then refreshes what the conversion changed', async () => {
    respond('transfers.convert.$post', { transferId: 'transfer-1' });
    renderMovement();

    // An expense left an account, so the picker asks where the money arrived.
    const picker = await screen.findByLabelText(m.transactions_convert_to());
    await screen.findByRole('option', { name: 'Destino · EUR' });
    // The movement sits on Origen, so the other side can never be that same account.
    expect(screen.queryByRole('option', { name: 'Origen · EUR' })).toBeNull();
    // The movement is deleted and the transfer keeps no category: say so before submitting.
    expect(screen.getByText(m.transactions_convert_warning())).toBeTruthy();
    const readsBefore = countOf('balances.$get');

    fireEvent.change(picker, { target: { value: 'product:p2' } });
    // happy-dom does not always synthesize submit from a click, so submit the form directly.
    fireEvent.submit(picker.closest('form')!);

    await waitFor(() => expect(countOf('transfers.convert.$post')).toBe(1));
    expect(calls.find((entry) => entry.path.endsWith('transfers.convert.$post'))?.args[0]).toEqual({
      json: { transactionId: 't1', otherSide: { type: 'product', id: 'p2' } },
    });
    // The movement is gone and the transfer replaced it: every view derived from them is read again.
    await waitFor(() => expect(countOf('balances.$get')).toBeGreaterThan(readsBefore));
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_transfer_converted());
  });

  it('says which recurring transfer the conversion settled (#242)', async () => {
    respond('transfers.convert.$post', {
      transferId: 'transfer-1',
      settledRecurring: { name: 'Ahorro', dueOn: '2026-12-01', nextDueOn: '2027-01-01' },
    });
    renderMovement();
    const picker = await screen.findByLabelText(m.transactions_convert_to());
    await screen.findByRole('option', { name: 'Destino · EUR' });
    fireEvent.change(picker, { target: { value: 'product:p2' } });
    fireEvent.submit(picker.closest('form')!);

    const settled = m.toast_recurring_settled({
      name: 'Ahorro',
      day: formatDay('2026-12-01'),
      next: formatDay('2027-01-01'),
    });
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(`${m.toast_transfer_converted()} ${settled}`),
    );
  });
});
