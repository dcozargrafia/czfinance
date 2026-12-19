import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { resetApi, respond } from '#/test/fake-api';
import { BudgetsPage } from './budgets-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Dialogs are not the subject: inline their trigger so the buttons are reachable.
vi.mock('#/shared/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));

const SAFE_TO_SPEND = {
  currency: 'EUR',
  day: '2026-12-18',
  periodEnd: '2027-01-01',
  daysLeft: 14,
  available: 1000,
  setAside: 0,
  setAsideCents: 0,
  expectedIncome: 0,
  futureInstallments: 0,
  pendingBills: 200,
  cardPayments: 0,
  setAsides: 0,
  free: 800,
  daily: 57.14,
  target: 900,
  targetDaily: 64.28,
  allowed: 57.14,
  cappedByTarget: false,
  cards: [],
};

const BUDGETS = [{ id: 'budget-1', categoryId: 'cat-food', currency: 'EUR', limit: 500, spent: 200, ratio: 0.4 }];

const CATEGORIES = [{ id: 'cat-food', name: 'Food', kind: 'expense', icon: null, color: null }];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BudgetsPage />
    </QueryClientProvider>,
  );
}

function answer(overrides?: { budgets?: unknown[] }) {
  respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
  respond('budgets.$get', overrides?.budgets ?? BUDGETS);
  respond('categories.$get', CATEGORIES);
  respond('spending.safe-to-spend.$get', SAFE_TO_SPEND);
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

describe('budgets page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('numbers the safe-to-spend card first and the limits after it (T4)', async () => {
    answer();
    renderPage();

    expect(await screen.findByText(m.budgets_today())).toBeTruthy();
    expect(await screen.findByText(m.spending_title())).toBeTruthy();
    expect(headings()).toEqual([`01${m.budgets_today()}`, `02${m.budgets_limits()}`]);

    expect(screen.getByText(formatMoney(SAFE_TO_SPEND.allowed, 'EUR'))).toBeTruthy();
    expect(screen.getByRole('button', { name: m.spending_set_target() })).toBeTruthy();
    expect(screen.getByText('Food')).toBeTruthy();
  });

  it('keeps the limits empty state under the safe-to-spend card (preserve)', async () => {
    answer({ budgets: [] });
    renderPage();

    expect(await screen.findByText(m.budgets_empty())).toBeTruthy();
    expect(headings()).toEqual([`01${m.budgets_today()}`, `02${m.budgets_limits()}`]);
  });
});
