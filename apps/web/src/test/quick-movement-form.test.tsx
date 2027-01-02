import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import TransactionForm from '#/features/transactions/new-transaction-form';
import { lastSourceStorageKey } from '#/shared/last-source';
import type { Transaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'u1' } } }) },
}));

// Radix selects need a browser; a native select carries the chosen value the same way.
vi.mock('@dqfinance/ui/select', () => ({
  Select: ({
    children,
    value,
    defaultValue,
    onValueChange,
    name,
    required,
  }: {
    children?: ReactNode;
    value?: string;
    defaultValue?: string;
    onValueChange?: (value: string) => void;
    name?: string;
    required?: boolean;
  }) => (
    <select
      name={name}
      value={value}
      defaultValue={value === undefined ? (defaultValue ?? '') : undefined}
      onChange={(event) => onValueChange?.(event.target.value)}
      required={required}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => (
    <option value={value}>{typeof children === 'string' ? children : value}</option>
  ),
}));

// The source picker is a Select too; the native one carries the choice the same way.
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
        { id: 'account-1', name: 'Cuenta', last4: '1332', products: [product('p1', 'Main'), product('p2', 'Card')] },
      ],
    },
  ],
  cashWallets: [],
};

const CATEGORIES = [
  { id: 'c1', kind: 'expense', name: 'Food', systemKey: null, icon: 'utensils', color: 'moss' },
  { id: 'c2', kind: 'expense', name: 'Fuel', systemKey: null, icon: 'fuel', color: 'moss' },
  { id: 'c3', kind: 'expense', name: 'Rent', systemKey: null, icon: 'house', color: 'moss' },
];

const movement = (over: Partial<Transaction> = {}): Transaction => ({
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
  occurredAt: '2026-12-01T10:00:00.000Z',
  excluded: false,
  refund: false,
  ...over,
});

const inCategory = (id: string) => movement({ category: { id, name: id, system: false } });

/** Answers the source history the form asks for with `bySource[sourceId]`. */
function respondForForm(bySource: Record<string, Transaction[]> = {}) {
  respond('accounts.$get', TREE);
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
  respond('categories.$get', CATEGORIES);
  respond('settings.$get', { settings: { currencies: ['EUR'] } });
  respond('transactions.$get', []);
  for (const [sourceId, history] of Object.entries(bySource)) {
    respond(
      'transactions.$get',
      history,
      (args) => (args[0] as { query: { sourceId?: string } }).query.sourceId === sourceId,
    );
  }
  respond('transactions.$post', {});
}

const historyCallFor = (sourceId: string) =>
  calls.some(
    (entry) =>
      entry.path.endsWith('transactions.$get') &&
      (entry.args[0] as { query: { sourceId?: string } }).query.sourceId === sourceId,
  );
const posted = () =>
  (calls.find((entry) => entry.path.endsWith('transactions.$post'))?.args[0] as { json: Record<string, unknown> })
    ?.json;

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const sourceSelect = () => screen.getByLabelText(m.label_source()) as HTMLSelectElement;
const categorySelect = () => document.querySelector('select[name="categoryId"]') as HTMLSelectElement;
const saveButton = () => screen.getByRole('button', { name: m.transactions_submit() }) as HTMLButtonElement;

/**
 * The one tap on Save. jsdom flags every value of the amount input as a step mismatch
 * (min 0.01 with step 0.01 trips its float arithmetic), so the tap is the enabled button plus a submit.
 */
function tapSave() {
  expect(saveButton().disabled).toBe(false);
  fireEvent.submit(saveButton().closest('form')!);
}

describe('the quick new-movement form', () => {
  beforeEach(() => {
    resetApi();
    localStorage.clear();
    setLocale('en', { reload: false });
  });
  afterEach(cleanup);

  it('takes an amount and one tap: the last source and its most used category come chosen', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'expense'), 'product:p2');
    respondForForm({ p2: [inCategory('c2'), inCategory('c1'), inCategory('c2')] });
    wrap(<TransactionForm close={() => {}} />);

    await waitFor(() => expect(sourceSelect().value).toBe('product:p2'));
    await waitFor(() => expect(categorySelect().value).toBe('c2'));
    fireEvent.change(screen.getByLabelText(m.label_amount()), { target: { value: '12.5' } });
    tapSave();

    await waitFor(() => expect(posted()).toBeTruthy());
    expect(posted()).toMatchObject({
      type: 'expense',
      amount: 12.5,
      source: { type: 'product', id: 'p2' },
      categoryId: 'c2',
      excluded: false,
    });
  });

  it('records the income that was expected, with its amount, in a source of its currency (#247)', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'income'), 'product:usd');
    respondForForm();
    const usd = { ...product('usd', 'Dollars'), currency: 'USD' };
    const bank = TREE.banks[0]!;
    respond('accounts.$get', {
      ...TREE,
      banks: [{ ...bank, accounts: [{ ...bank.accounts[0]!, products: [product('p1', 'Main'), usd] }] }],
    });
    respond('categories.$get', [{ ...CATEGORIES[0]!, id: 'pay', kind: 'income' }]);
    const expected = { id: 'salary', dueOn: '2026-11-05', amount: 2000, currency: 'EUR' };
    wrap(<TransactionForm close={() => {}} fixedType="income" expected={expected} />);

    await waitFor(() => expect(sourceSelect().value).toBe('product:p1'));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    tapSave();
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(posted()).toMatchObject({
      type: 'income',
      amount: 2000,
      expectedIncome: { id: 'salary', dueOn: '2026-11-05' },
    });
  });

  it('remembers the source of a created movement for the next one of the same type', async () => {
    respondForForm();
    wrap(<TransactionForm close={() => {}} />);

    // Two sources and no memory: nothing is proposed, so nothing can be saved by mistake.
    await waitFor(() => expect(sourceSelect().options.length).toBe(3));
    expect(sourceSelect().value).toBe('');
    expect(saveButton().disabled).toBe(true);

    fireEvent.change(sourceSelect(), { target: { value: 'product:p1' } });
    fireEvent.change(screen.getByLabelText(m.label_amount()), { target: { value: '3' } });
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    tapSave();

    await waitFor(() => expect(localStorage.getItem(lastSourceStorageKey('u1', 'expense'))).toBe('product:p1'));
    expect(localStorage.getItem(lastSourceStorageKey('u1', 'income'))).toBeNull();
  });

  it('waits for the source history before an expense can be saved, so a quick tap gets its category', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'expense'), 'product:p2');
    let answer: (history: Transaction[]) => void = () => {};
    const pending = new Promise<Transaction[]>((resolve) => (answer = resolve));
    respondForForm();
    respond(
      'transactions.$get',
      pending,
      (args) => (args[0] as { query: { sourceId?: string } }).query.sourceId === 'p2',
    );
    wrap(<TransactionForm close={() => {}} />);

    await waitFor(() => expect(historyCallFor('p2')).toBe(true));
    fireEvent.change(screen.getByLabelText(m.label_amount()), { target: { value: '7' } });
    expect(saveButton().disabled).toBe(true);

    answer([inCategory('c2')]);
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(categorySelect().value).toBe('c2');
  });

  it('keeps a category picked by hand when another source proposes a different one', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'expense'), 'product:p1');
    respondForForm({ p1: [inCategory('c1')], p2: [inCategory('c2'), inCategory('c2')] });
    wrap(<TransactionForm close={() => {}} />);

    await waitFor(() => expect(categorySelect().value).toBe('c1'));
    fireEvent.change(categorySelect(), { target: { value: 'c3' } });
    fireEvent.change(sourceSelect(), { target: { value: 'product:p2' } });

    await waitFor(() => expect(historyCallFor('p2')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(categorySelect().value).toBe('c3');
  });

  it('folds the optional fields of a new movement under "More details"', async () => {
    respondForForm();
    wrap(<TransactionForm close={() => {}} />);

    const details = (await screen.findByText(m.transactions_more_details())).closest('details')!;
    expect(details.open).toBe(false);
    for (const label of [m.label_date(), m.transactions_excluded_toggle()]) {
      expect(details.contains(screen.getByLabelText(label))).toBe(true);
    }
    expect(details.contains(screen.getByLabelText(m.label_amount()))).toBe(false);
    expect(details.contains(sourceSelect())).toBe(false);
    expect(details.contains(categorySelect())).toBe(false);
  });

  it('shows every field when editing a movement', async () => {
    respondForForm();
    wrap(<TransactionForm close={() => {}} transaction={movement()} />);

    await waitFor(() => expect(sourceSelect().value).toBe('product:p1'));
    expect(screen.queryByText(m.transactions_more_details())).toBeNull();
    expect(document.querySelector('details')).toBeNull();
    expect(categorySelect().value).toBe('c1');
    expect(calls.some((entry) => entry.path.endsWith('transactions.$get'))).toBe(false);
  });

  /** Each kind has its own categories, as the API answers them. */
  function respondForRefund() {
    respondForForm({ p1: [inCategory('c2')] });
    respond(
      'categories.$get',
      [{ ...CATEGORIES[0]!, id: 'pay', kind: 'income' }],
      (args) => (args[0] as { query: { kind?: string } }).query.kind === 'income',
    );
  }
  const refundToggle = () => screen.queryByLabelText(m.transactions_refund_toggle()) as HTMLInputElement | null;

  it('records an income as a refund in an expense category (#253)', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'income'), 'product:p1');
    respondForRefund();
    wrap(<TransactionForm close={() => {}} fixedType="income" />);

    await waitFor(() => expect(categorySelect().value).toBe('pay'));
    expect(refundToggle()!.checked).toBe(false);
    fireEvent.click(refundToggle()!);
    await waitFor(() => expect([...categorySelect().options].map((option) => option.value)).toContain('c3'));
    fireEvent.change(categorySelect(), { target: { value: 'c3' } });
    fireEvent.change(screen.getByLabelText(m.label_amount()), { target: { value: '30' } });
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    tapSave();

    await waitFor(() => expect(posted()).toBeTruthy());
    expect(posted()).toMatchObject({ type: 'income', refund: true, categoryId: 'c3' });
  });

  it('offers the mark only to an income, and sends it off for the rest (#253)', async () => {
    localStorage.setItem(lastSourceStorageKey('u1', 'expense'), 'product:p1');
    respondForRefund();
    wrap(<TransactionForm close={() => {}} />);
    await waitFor(() => expect(categorySelect().value).toBe('c2'));
    expect(refundToggle()).toBeNull();
    fireEvent.change(screen.getByLabelText(m.label_amount()), { target: { value: '5' } });
    tapSave();
    await waitFor(() => expect(posted()).toMatchObject({ type: 'expense', refund: false }));
  });

  it('opens a refund with its mark and its expense category (#253)', async () => {
    respondForRefund();
    wrap(<TransactionForm close={() => {}} transaction={movement({ type: 'income', refund: true })} />);
    await waitFor(() => expect(categorySelect().value).toBe('c1'));
    expect(refundToggle()!.checked).toBe(true);
  });
});
