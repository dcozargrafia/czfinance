import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IncomeForm } from '#/features/expected-incomes/income-management';
import { EditRecurringDialog } from '#/features/recurring-expenses/edit-recurring-dialog';
import { RecurringExpenseForm } from '#/features/recurring-expenses/new-recurring-form';
import { RecurringTransferForm } from '#/features/recurring-transfers/new-recurring-transfer-form';
import { TransferForm } from '#/features/transfers/new-transfer-dialog';
import type { Transfer } from '#/features/transfers/transfers-api';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix's list needs a browser; the flow under test is what each form sends.
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({
    id,
    options,
    value,
    onChange,
  }: {
    id: string;
    options: { key: string; label: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <select id={id} data-testid={id} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="" />
      {options.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

const DUE = '2026-11-10';
const product = (id: string, name: string, currency = 'EUR') => ({ id, name, currency, pockets: [], cards: [] });

const EXPENSE = {
  id: 'bill',
  name: 'Netflix',
  amount: 12.99,
  currency: 'EUR',
  source: { type: 'product' as const, id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  category: { id: 'subs', name: 'Suscripciones' },
  frequency: 'monthly' as const,
  startsOn: '2026-10-10',
  nextDueOn: DUE,
  active: true,
  undoableSkip: null,
};
const RECURRING_TRANSFER = {
  id: 'savings',
  name: 'Ahorro',
  amount: 150,
  currency: 'EUR',
  from: { type: 'product' as const, id: 'p1', name: 'Corriente' },
  to: { type: 'product' as const, id: 'p2', name: 'Ahorro' },
  frequency: 'monthly' as const,
  startsOn: DUE,
  nextDueOn: DUE,
  active: true,
  undoableSkip: null,
};
const INCOME = {
  id: 'salary',
  name: 'Nómina',
  amount: 2000,
  currency: 'EUR',
  frequency: 'monthly' as const,
  nextOn: '2027-02-28',
  anchorOn: '2027-01-31',
  undoableSkip: null,
  lastArrival: null,
};
const TRANSFER: Transfer = {
  id: 'tr',
  type: 'own_same_bank',
  from: { type: 'product', id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  to: { type: 'product', id: 'p2', name: 'Ahorro', bankName: 'Openbank', last4: '1332' },
  sentAmount: 200,
  sentCurrency: 'EUR',
  receivedAmount: 200,
  receivedCurrency: 'EUR',
  fee: 1.5,
  fxDifference: null,
  note: 'Colchón',
  converted: false,
  fromInbox: false,
  bankCharges: { inbox: 0, lost: 0 },
  recurringTransferId: null,
  reopensDueOn: null,
  sentAt: '2026-11-20T12:00:00.000Z',
  receivedAt: '2026-11-22T08:00:00.000Z',
};

function show(content: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrap = (node: React.ReactNode) => (
    <QueryClientProvider client={client}>
      <AppUiStrings>{node}</AppUiStrings>
    </QueryClientProvider>
  );
  const view = render(wrap(content));
  return { rerender: (node: React.ReactNode) => view.rerender(wrap(node)) };
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Submits once the accounts loaded, and answers the body the form sent. */
async function save(path: string) {
  const button = screen.getByRole<HTMLButtonElement>('button', { name: m.action_save() });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.submit(button.closest('form')!);
  await waitFor(() => expect(calls.some((call) => call.path.endsWith(path))).toBe(true));
  const [args] = calls.filter((call) => call.path.endsWith(path)).at(-1)!.args as [{ json: object }];
  // The undefined fields never reach the wire.
  return JSON.parse(JSON.stringify(args.json));
}

describe('editing the plan and the transfers (#172)', () => {
  beforeEach(() => {
    resetApi();
    respond('accounts.$get', {
      banks: [
        {
          id: 'b',
          name: 'Openbank',
          accounts: [
            {
              id: 'a',
              products: [product('p1', 'Corriente'), product('p2', 'Ahorro'), product('p3', 'Dólares', 'USD')],
            },
          ],
        },
      ],
      cashWallets: [],
    });
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
    respond('categories.$get', [{ id: 'subs', name: 'Suscripciones', kind: 'expense', systemKey: null }]);
    respond('settings.$get', { currencies: ['EUR', 'USD'] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('sends only a new price, even when the list moved the date behind the form', async () => {
    const close = vi.fn();
    const { rerender } = show(<RecurringExpenseForm close={close} expense={EXPENSE} />);
    type(/^(Cantidad|Amount)/, '15');
    rerender(<RecurringExpenseForm close={close} expense={{ ...EXPENSE, nextDueOn: '2026-12-10' }} />);
    expect(await save('recurring-expenses.:id.$patch')).toEqual({ amount: 15 });
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_updated());
  });

  it('sends a new date with the one it was made on, and says why it was refused', async () => {
    fail('recurring-expenses.:id.$patch', 409, 'recurring_changed', 'Changed elsewhere');
    const close = vi.fn();
    show(<RecurringExpenseForm close={close} expense={EXPENSE} />);
    type(m.recurring_next_on(), '2026-11-15');
    expect(await save('recurring-expenses.:id.$patch')).toEqual({ nextDueOn: '2026-11-15', expectedDueOn: DUE });
    expect((await screen.findByRole('alert')).textContent).toContain('Changed elsewhere');
    expect(close).not.toHaveBeenCalled();
  });

  it('empties the amount when the new account holds another currency', async () => {
    show(<RecurringExpenseForm close={() => {}} expense={EXPENSE} />);
    await screen.findByText('Dólares');
    fireEvent.change(screen.getByTestId('recurring-source'), { target: { value: 'product:p3' } });
    expect(screen.getByLabelText<HTMLInputElement>(/\(USD\)/).value).toBe('');
    type(/\(USD\)/, '14');
    expect(await save('recurring-expenses.:id.$patch')).toEqual({
      source: { type: 'product', id: 'p3' },
      currency: 'USD',
      amount: 14,
    });
  });

  it('offers no edit on an expense that became a transfer', () => {
    show(<EditRecurringDialog expense={{ ...EXPENSE, active: false }} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('edits a recurring transfer, in cents', async () => {
    show(<RecurringTransferForm close={() => {}} transfer={RECURRING_TRANSFER} />);
    type(/^(Cantidad|Amount)/, '175.5');
    expect(await save('recurring-transfers.:id.$patch')).toEqual({ amountCents: 17550 });
  });

  it('edits an income without touching its date', async () => {
    show(<IncomeForm close={() => {}} income={INCOME} />);
    type(/^(Cuánto|How much)/, '2100');
    expect(await save('incomes.:id.$patch')).toEqual({ amount: 2100 });
  });

  it('sends only the note of a transfer, and never a date after its arrival', async () => {
    show(<TransferForm close={() => {}} transfer={TRANSFER} />);
    expect((await screen.findByLabelText<HTMLInputElement>(m.label_date())).max).toBe('2026-11-22');
    type(new RegExp(`^${m.label_note()}`), '');
    expect(await save('transfers.:id.$patch')).toEqual({ note: null });
    type(m.label_date(), '2026-11-22');
    expect(await save('transfers.:id.$patch')).toEqual({ note: null, sentAt: TRANSFER.receivedAt });
  });

  it('sends the money of a transfer together, and a removed fee as none', async () => {
    show(<TransferForm close={() => {}} transfer={TRANSFER} />);
    await screen.findByLabelText(m.label_date());
    type(new RegExp(`^${m.label_fee()}`), '');
    expect(await save('transfers.:id.$patch')).toEqual({
      from: { type: 'product', id: 'p1' },
      to: { type: 'product', id: 'p2' },
      amount: 200,
      fee: null,
    });
  });
});
