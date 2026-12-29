import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { BankConnectionsSection } from '#/features/accounts/bank-connections-section';
import { CalendarPage } from '#/features/calendar/calendar-page';
import { useCategories } from '#/features/categories/categories-api';
import { RecurringPage } from '#/features/recurring-expenses/recurring-page';
import { CategoriesSection } from '#/features/settings/sections/categories-section';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/spending/forecast-chart', () => ({ ForecastChart: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useLocation: () => '',
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

const show = (page: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AppUiStrings>{page}</AppUiStrings>
    </QueryClientProvider>,
  );
const asked = (path: string) => calls.filter((call) => call.path.endsWith(path)).length;
const isPending = (args: unknown[]) => (args[0] as { query: { pending?: boolean } }).query.pending === true;

describe('a section whose read failed never says that it is empty', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    for (const path of ['recurring-expenses.$get', 'suggestions.$get', 'incomes.$get', 'recurring-transfers.$get'])
      respond(path, []);
    respond('card-statements.cycles.$get', []);
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
    respond('categories.$get', []);
  });
  afterEach(cleanup);

  it('recurring: nothing to confirm only when every list answered', async () => {
    fail('card-statements.cycles.$get', 500, 'internal', 'Cards are down');
    show(<RecurringPage />);
    expect((await screen.findByRole('alert')).textContent).toBe('Cards are down');
    await screen.findByText(m.recurring_empty());
    expect(screen.queryByText(m.overview_pending_empty())).toBeNull();

    const others = asked('recurring-transfers.$get');
    respond('card-statements.cycles.$get', []);
    fireEvent.click(screen.getByRole('button', { name: m.action_retry() }));
    expect(await screen.findByText(m.overview_pending_empty())).toBeTruthy();
    expect(asked('cycles.$get')).toBe(2);
    expect(asked('recurring-transfers.$get')).toBe(others);
  });

  it('recurring: the failed plan is told in the plan, not in what is due', async () => {
    fail('recurring-expenses.$get', 500, 'internal', 'Plan is down', (args) => !isPending(args));
    show(<RecurringPage />);
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    expect(screen.queryByText(m.recurring_empty())).toBeNull();
    expect(await screen.findByText(m.overview_pending_empty())).toBeTruthy();
  });

  it('settings: the categories', async () => {
    fail('categories.$get', 500, 'internal', 'Categories are down');
    const Categories = () => <CategoriesSection categories={useCategories()} />;
    show(<Categories />);
    expect((await screen.findByRole('alert')).textContent).toBe('Categories are down');
    expect(screen.queryByText(m.settings_categories_empty())).toBeNull();
  });

  it('calendar: a day whose plan is unknown', async () => {
    respond('transactions.$get', []);
    respond('by-category.$get', { month: '2026-12', currencies: [] });
    fail('calendar.$get', 500, 'internal', 'Calendar is down');
    show(<CalendarPage />);
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.queryByText(m.calendar_day_empty())).toBeNull();
  });

  it('accounts: the bank credentials', async () => {
    respond('bank-sync.connections.$get', []);
    fail('bank-sync.credentials.$get', 500, 'internal', 'Credentials are down');
    show(<BankConnectionsSection />);
    expect((await screen.findByRole('alert')).textContent).toBe('Credentials are down');
    expect(screen.queryByText(m.bank_connections_setup())).toBeNull();
  });
});
