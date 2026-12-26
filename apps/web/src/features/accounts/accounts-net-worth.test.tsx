import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { fail, resetApi, respond } from '#/test/fake-api';
import { AccountsPage } from './accounts-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/accounts/bank-connections-section', () => ({ BankConnectionsSection: () => null }));
// Recharts is a heavy leaf and not the subject: the stub names the currency the chart was given.
vi.mock('#/features/balances/balance-chart-graph', () => ({
  default: ({ currency }: { currency: string }) => <p>{`${m.history_title()} ${currency}`}</p>,
}));
vi.mock('@dqfinance/ui/dropdown-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return { DropdownMenu: Pass, DropdownMenuTrigger: Pass, DropdownMenuContent: Pass, DropdownMenuItem: Pass };
});
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => ({}),
}));

const TREE = {
  banks: [
    {
      id: 'bank-1',
      name: 'Openbank',
      accounts: [
        {
          id: 'account-1',
          name: 'Nomina',
          last4: '1332',
          products: [
            {
              id: 'product-1',
              type: 'savings',
              name: 'Ahorro',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              pockets: [],
              cards: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

const EMPTY_TREE = { banks: [], cashWallets: [] };

const BALANCES = {
  accounts: [
    {
      ref: { type: 'product', id: 'product-1' },
      name: 'Ahorro',
      bankName: 'Openbank',
      currency: 'EUR',
      balance: 10000,
    },
    { ref: { type: 'cash_wallet', id: 'cash-1' }, name: 'Efectivo', bankName: null, currency: 'COP', balance: 500000 },
  ],
  creditCards: [
    {
      ref: { type: 'card', id: 'card-1' },
      name: 'Tarjeta',
      currency: 'EUR',
      total: 640.25,
      available: null,
      debts: [],
    },
  ],
  inTransit: [],
};

function answer(tree: unknown) {
  respond('accounts.$get', tree);
  respond('balances.$get', BALANCES);
  respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
  respond('bank-sync.connections.$get', []);
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AccountsPage />
    </QueryClientProvider>,
  );
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

describe('accounts page net worth', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('numbers net worth first with every currency and the history chart (T5)', async () => {
    answer(TREE);
    renderPage();

    expect(await screen.findByText(m.overview_net_worth())).toBeTruthy();
    expect(headings()).toEqual([`01${m.overview_net_worth()}`, `02${m.accounts_by_bank()}`]);

    // Every currency keeps its own assets, card debt and net: nothing is summed across currencies.
    const section = screen.getByText(m.overview_net_worth()).closest('section')!;
    expect(section.textContent).toContain(formatMoney(9359.75, 'EUR'));
    expect(section.textContent).toContain(formatMoney(640.25, 'EUR'));
    // COP has no card debt, so its net and assets are the same figure and its liabilities are zero.
    expect(section.textContent).toContain(formatMoney(500000, 'COP'));
    expect(section.textContent).toContain(formatMoney(0, 'COP'));
    expect(screen.getAllByText(m.overview_assets())).toHaveLength(2);
    expect(screen.getAllByText(m.overview_liabilities())).toHaveLength(2);
    // The chart belongs to net worth and takes the primary currency.
    expect(await screen.findByText(`${m.history_title()} EUR`)).toBeTruthy();
  });

  it('shows an inline alert instead of zero figures when balances fail (R3-002)', async () => {
    answer(TREE);
    fail('balances.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(m.error_load());
    const section = screen.getByText(m.overview_net_worth()).closest('section')!;
    expect(section.contains(screen.getByRole('alert'))).toBe(true);
    expect(screen.queryByText(m.overview_assets())).toBeNull();
    expect(screen.queryByText(m.overview_liabilities())).toBeNull();
    expect(screen.queryByText(`${m.history_title()} EUR`)).toBeNull();
  });

  it('omits account figures instead of showing zero when balances fail (R3-002)', async () => {
    answer(TREE);
    fail('balances.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByText('Ahorro')).toBeTruthy();
    expect(screen.queryByText(formatMoney(0, 'EUR'))).toBeNull();
    expect(screen.queryByText(m.accounts_card_total({ amount: formatMoney(0, 'EUR') }))).toBeNull();
  });

  it('keeps the empty state when there is nothing to list (preserve)', async () => {
    answer(EMPTY_TREE);
    renderPage();

    expect(await screen.findByText(m.accounts_empty())).toBeTruthy();
    expect(headings()).toEqual([`01${m.overview_net_worth()}`]);
  });
});
