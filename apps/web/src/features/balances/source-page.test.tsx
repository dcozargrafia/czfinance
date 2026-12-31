import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';
import { SourcePage } from './source-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
// The chart and the dialogs are not the subject: the stats section's period control and its stacked
// totals are, because they share `period-totals.tsx` with the overview.
vi.mock('./balance-chart', () => ({ BalanceChart: () => null }));
vi.mock('#/features/accounts/adjust-balance-dialog', () => ({ AdjustBalanceDialog: () => null }));
vi.mock('#/features/accounts/edit-dialogs', () => ({ EditCardDialog: () => null, EditProductDialog: () => null }));
vi.mock('#/features/transfers/new-transfer-dialog', () => ({ NewTransferDialog: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const BALANCES = {
  accounts: [
    {
      ref: { type: 'product', id: 'product-1' },
      name: 'Savings',
      bankName: 'Openbank',
      currency: 'EUR',
      balance: 1000,
    },
  ],
  creditCards: [],
  inTransit: [],
};

const ADJUSTMENTS = [
  {
    id: 'opening',
    source: { type: 'product', id: 'product-1' },
    currency: 'EUR',
    observedBalance: 1000,
    delta: 1000,
    isOpening: true,
    note: null,
    adjustedAt: '2026-12-15T15:00:00Z',
  },
];

function renderPage() {
  respond('balances.$get', BALANCES);
  respond('accounts.$get', { banks: [], cashWallets: [] });
  respond('transactions.$get', []);
  respond('transactions.summary.$get', [
    { type: 'expense', currency: 'EUR', amount: 100 },
    { type: 'income', currency: 'EUR', amount: 250 },
  ]);
  respond('balance-adjustments.$get', ADJUSTMENTS);
  respond('documents.$get', []);
  respond('recurring-expenses.$get', []);
  respond('categories.$get', []);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SourcePage type="product" id="product-1" />
    </QueryClientProvider>,
  );
}

describe('source detail page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('keeps its 6M / 12M period control and its stacked spent, received and net figures (preserve)', async () => {
    renderPage();

    expect(await screen.findByText('Savings')).toBeTruthy();
    expect(screen.getByText(m.period_months({ count: 6 }))).toBeTruthy();
    expect(screen.getByText(m.period_months({ count: 12 }))).toBeTruthy();
    expect(screen.queryByText(m.period_week())).toBeNull();
    expect(screen.queryByText(m.period_year())).toBeNull();

    expect(screen.getByText(m.overview_spent())).toBeTruthy();
    expect(screen.getByText(m.overview_received())).toBeTruthy();
    expect(screen.getByText(m.label_net())).toBeTruthy();

    const fromOf = () =>
      calls
        .filter((call) => call.path.endsWith('transactions.summary.$get'))
        .map((call) => (call.args[0] as { query?: { from?: string } } | undefined)?.query?.from);
    const asked = fromOf().length;
    expect(asked).toBeGreaterThan(0);

    fireEvent.click(screen.getByText(m.period_months({ count: 12 })));
    expect(fromOf().length).toBeGreaterThan(asked);
  });

  it('numbers the sections in order when the adjustments arrive after the rest', async () => {
    renderPage();
    expect(await screen.findByText(m.source_adjustments())).toBeTruthy();
    const numbers = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent?.slice(0, 2));
    expect(numbers).toEqual(['01', '02', '03', '04', '05']);
  });
});
