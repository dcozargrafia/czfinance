import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { resetApi, respond } from '#/test/fake-api';
import { BudgetsPage } from './budgets-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Dialogs are not the subject: inline their trigger so the buttons are reachable.
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));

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

  it('holds only the category limits (#141)', async () => {
    answer();
    renderPage();

    expect(await screen.findByText('Food')).toBeTruthy();
    expect(headings()).toEqual([`01${m.budgets_limits()}`]);
  });

  it('names what is left as the overview does, in both languages (#182)', () => {
    for (const locale of ['en', 'es'] as const) {
      const overview = m.overview_watch_left({ amount: '' }, { locale }).trim().toLowerCase();
      expect(m.budgets_left({}, { locale }).toLowerCase()).toBe(overview);
    }
  });

  it('explains how to start when there are no limits', async () => {
    answer({ budgets: [] });
    renderPage();

    expect(await screen.findByText(m.budgets_empty())).toBeTruthy();
    expect(headings()).toEqual([`01${m.budgets_limits()}`]);
  });
});
