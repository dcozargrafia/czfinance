import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import TransactionForm from '#/features/transactions/new-transaction-form';
import { TransactionDetailDialog } from '#/features/transactions/transaction-detail-dialog';
import { TransactionRow } from '#/features/transactions/transaction-row';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import type { Transaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { formatSignedAmount } from '#/shared/money';
import { calls, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));

// Radix dialogs need a browser; the flow is what the row, the detail and the list carry.
vi.mock('@dqfinance/ui/dialog', async () => {
  const { createContext, useContext } = await import('react');
  const Open = createContext<{ open: boolean; setOpen: (next: boolean) => void }>({
    open: false,
    setOpen: () => {},
  });
  return {
    Dialog: ({
      open,
      onOpenChange,
      children,
    }: {
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      children?: ReactNode;
    }) => (
      <Open.Provider value={{ open: Boolean(open), setOpen: (next) => onOpenChange?.(next) }}>{children}</Open.Provider>
    ),
    DialogTrigger: ({ children }: { children?: ReactNode }) => {
      const { setOpen } = useContext(Open);
      return <span onClick={() => setOpen(true)}>{children}</span>;
    },
    DialogContent: ({ children }: { children?: ReactNode }) => {
      const { open } = useContext(Open);
      return open ? <div>{children}</div> : null;
    },
    DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    DialogTitle: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    DialogDescription: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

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

const TREE = {
  banks: [
    {
      id: 'bank-1',
      name: 'Openbank',
      accounts: [
        {
          id: 'account-1',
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
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

const BALANCES = { accounts: [], creditCards: [], inTransit: [], netWorth: [] };
const CATEGORIES = [{ id: 'c1', kind: 'expense', name: 'Food', systemKey: null, icon: 'utensils', color: 'moss' }];

const movement = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Origen', bankName: 'Openbank', last4: '1332' },
  category: { id: 'c1', name: 'Food', system: false },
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
  ...over,
});

const callTo = (path: string) => calls.find((entry) => entry.path.endsWith(path));

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function respondForForm() {
  respond('accounts.$get', TREE);
  respond('balances.$get', BALANCES);
  respond('categories.$get', CATEGORIES);
  respond('settings.$get', { settings: { currencies: ['EUR', 'COP'] } });
  // The source's history, which proposes the category of a new movement.
  respond('transactions.$get', []);
}

describe('marking a movement as not counting', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.search = {};
    router.navigate.mockReset();
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('sends excluded false by default and true when toggled in the new-movement form (S5)', async () => {
    respondForForm();
    respond('transactions.$post', {});
    wrap(<TransactionForm close={() => {}} />);

    const sourceSelect = await screen.findByLabelText(m.label_source());
    await waitFor(() => expect(within(sourceSelect).getByRole('option', { name: /Origen/ })).toBeTruthy());
    fireEvent.change(sourceSelect, { target: { value: 'product:p1' } });
    // A new movement folds the mark under "More details".
    fireEvent.click(screen.getByText(m.transactions_more_details()));
    const toggle = screen.getByRole('checkbox', { name: m.transactions_excluded_toggle() }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    fireEvent.submit(toggle.closest('form')!);

    await waitFor(() => expect(callTo('transactions.$post')).toBeTruthy());
    expect((callTo('transactions.$post')?.args[0] as { json: Record<string, unknown> }).json.excluded).toBe(true);
  });

  it('keeps the current mark when editing and lets it be turned off again (S5)', async () => {
    respondForForm();
    respond('transactions.:id.$patch', {});
    wrap(<TransactionForm transaction={movement({ excluded: true })} close={() => {}} />);

    const toggle = (await screen.findByRole('checkbox', {
      name: m.transactions_excluded_toggle(),
    })) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    fireEvent.submit(toggle.closest('form')!);

    await waitFor(() => expect(callTo('transactions.:id.$patch')).toBeTruthy());
    expect((callTo('transactions.:id.$patch')?.args[0] as { json: Record<string, unknown> }).json.excluded).toBe(false);
  });

  it('shows the badge and screen-reader text on an excluded row, keeping its signed amount (S7)', () => {
    const transaction = movement({ excluded: true });
    render(
      <ul>
        <TransactionRow transaction={transaction} />
      </ul>,
    );

    expect(screen.getByText(m.transactions_excluded_badge())).toBeTruthy();
    expect(screen.getByText(m.transactions_excluded_sr())).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toContain(formatSignedAmount('expense', 45.5, 'EUR'));
  });

  it('shows the badge and screen-reader text in the detail sheet too (S7)', async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
      >
        <TransactionDetailDialog
          transaction={movement({ excluded: true })}
          trigger={<button type="button">Compra</button>}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Compra' }));
    expect(await screen.findByText(m.transactions_excluded_badge())).toBeTruthy();
    expect(screen.getByText(m.transactions_excluded_sr())).toBeTruthy();
  });

  it('marks three selected movements as not counting in one write and clears the selection (S6)', async () => {
    respond('accounts.$get', TREE);
    respond('categories.$get', []);
    respond('balances.$get', BALANCES);
    respond('transactions.page.$get', {
      nextCursor: null,
      items: [
        movement({ id: 't1', title: 'Compra 1', occurredAt: '2026-12-01T10:00:00.000Z' }),
        movement({ id: 't2', title: 'Compra 2', occurredAt: '2026-12-02T10:00:00.000Z' }),
        movement({ id: 't3', title: 'Compra 3', occurredAt: '2026-12-03T10:00:00.000Z' }),
      ],
    });
    respond('transactions.exclusion.$post', { updated: 3 });
    wrap(<TransactionsPage />);

    fireEvent.click(await screen.findByRole('button', { name: m.transactions_select() }));
    for (const title of ['Compra 1', 'Compra 2', 'Compra 3']) {
      const checkbox = (await screen.findByRole('checkbox', {
        name: new RegExp(`^${title}`),
      })) as HTMLInputElement;
      fireEvent.click(checkbox);
    }
    expect(screen.queryByRole('button', { name: m.transactions_included_action() })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: m.transactions_excluded_action() }));

    await waitFor(() => expect(callTo('transactions.exclusion.$post')).toBeTruthy());
    expect(callTo('transactions.exclusion.$post')?.args[0]).toEqual({
      json: { ids: ['t1', 't2', 't3'], excluded: true },
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: m.transactions_excluded_action() })).toBeNull());
  });

  it('offers counting again only when a selected movement is excluded, and sends only those ids (S6)', async () => {
    respond('accounts.$get', TREE);
    respond('categories.$get', []);
    respond('balances.$get', BALANCES);
    respond('transactions.page.$get', {
      nextCursor: null,
      items: [
        movement({ id: 't1', title: 'Compra 1', excluded: true }),
        movement({ id: 't2', title: 'Compra 2', occurredAt: '2026-12-02T10:00:00.000Z' }),
      ],
    });
    respond('transactions.exclusion.$post', { updated: 1 });
    wrap(<TransactionsPage />);

    fireEvent.click(await screen.findByRole('button', { name: m.transactions_select() }));
    fireEvent.click(
      (await screen.findByRole('checkbox', {
        name: /^Compra 1/,
      })) as HTMLInputElement,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: /^Compra 2/ }));
    expect(screen.getByRole('button', { name: m.transactions_excluded_action() })).toBeTruthy();
    // Both apply to a mixed selection, so the second waits in the sheet.
    fireEvent.click(screen.getByRole('button', { name: m.selection_more() }));
    fireEvent.click(screen.getByRole('button', { name: m.transactions_included_action() }));

    await waitFor(() => expect(callTo('transactions.exclusion.$post')).toBeTruthy());
    expect(callTo('transactions.exclusion.$post')?.args[0]).toEqual({
      json: { ids: ['t1'], excluded: false },
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: m.transactions_included_action() })).toBeNull());
  });
});
