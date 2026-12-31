import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
const router = vi.hoisted(() => ({ search: {} as Record<string, string | undefined>, navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => router.search,
  useNavigate: () => router.navigate,
  useRouter: () => idleRouter,
}));
vi.mock('#/shared/dates', async (original) => ({
  ...(await original<typeof import('#/shared/dates')>()),
  today: () => '2026-12-31',
}));

function open(search: typeof router.search = {}) {
  router.search = search;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransactionsPage />
      </AppUiStrings>
    </QueryClientProvider>
  );
  const view = render(tree());
  return (next: typeof router.search) => {
    router.search = next;
    view.rerender(tree());
  };
}

const jump = () => screen.getByRole('button', { name: m.transactions_go_to_month() });
const newest = () => screen.queryByRole('button', { name: m.transactions_see_newest() });
const status = () => document.querySelector('p[role="status"]')!.textContent;
/** The period in the URL after the last navigation, and whether it is a new place of the history. */
function wentTo() {
  const { search, ...how } = router.navigate.mock.lastCall![0] as { search: (previous: object) => object };
  return { search: JSON.parse(JSON.stringify(search(router.search))) as object, how };
}
async function openGrid() {
  await waitFor(() => expect(calls.some(({ path }) => path.endsWith('first-day.$get'))).toBe(true));
  fireEvent.click(jump());
  const dialog = await screen.findByRole('dialog');
  const month = (name: string) => within(dialog).getByRole('button', { name }) as HTMLButtonElement;
  return { dialog, month };
}

describe('going to a month in Movements (#283)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    router.navigate.mockReset();
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('categories.$get', []);
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('transactions.page.$get', { items: [], nextCursor: null });
    respond('transactions.first-day.$get', { day: '2025-02-20' });
  });
  afterEach(cleanup);

  it('goes to a month of another year, at a new place of the history, with the other filters on', async () => {
    open({ q: 'gym', type: 'expense', source: 'product:p1' });
    const { month } = await openGrid();
    fireEvent.click(month(m.transactions_previous_year()));
    fireEvent.click(month('November 2025'));
    expect(wentTo()).toEqual({
      search: { q: 'gym', type: 'expense', source: 'product:p1', to: '2025-11-30' },
      how: { to: '/transactions' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(jump());
  });

  it('offers the months from the first movement to this one', async () => {
    open();
    const { dialog, month } = await openGrid();
    expect(month(m.transactions_next_year()).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(month(m.transactions_next_year()));
    expect(within(dialog).getByText('2026')).toBeTruthy();

    fireEvent.click(month(m.transactions_previous_year()));
    await waitFor(() => expect(month('January 2025').disabled).toBe(true));
    expect(month('February 2025').disabled).toBe(false);
    expect(month(m.transactions_previous_year()).getAttribute('aria-disabled')).toBe('true');
  });

  it('opens on the year of the month it is at, with that month marked', async () => {
    open({ to: '2025-11-30' });
    const { month } = await openGrid();
    expect(month('November 2025').getAttribute('aria-pressed')).toBe('true');
    expect(month('October 2025').getAttribute('aria-pressed')).toBe('false');
  });

  it('takes the spent month away, and a start date after the month', async () => {
    open({ spentMonth: '2026-12', spentCurrency: 'EUR', type: 'expense' });
    const { month } = await openGrid();
    fireEvent.click(month('October 2026'));
    expect(wentTo().search).toEqual({ type: 'expense', to: '2026-10-31' });
    cleanup();

    open({ from: '2026-11-15' });
    fireEvent.click((await openGrid()).month('October 2026'));
    expect(wentTo().search).toEqual({ to: '2026-10-31' });
  });

  it('this month is the newest end of the list, movements dated later included', async () => {
    open({ to: '2025-11-30', q: 'gym' });
    const { month } = await openGrid();
    fireEvent.click(month(m.transactions_next_year()));
    fireEvent.click(month('December 2026'));
    expect(wentTo().search).toEqual({ q: 'gym' });
  });

  it('says what is left out, also over an empty list, and one tap brings it back', async () => {
    const goTo = open({ q: 'gym' });
    expect(newest()).toBeNull();
    expect(status()).toBe(m.transactions_newest_first());

    goTo({ q: 'gym', to: '2025-11-30' });
    expect(status()).toBe('November 2025 and earlier');
    expect(await screen.findByText(m.transactions_search_empty())).toBeTruthy();
    fireEvent.click(newest()!);
    expect(wentTo()).toEqual({ search: { q: 'gym' }, how: { to: '/transactions' } });
    expect(document.activeElement).toBe(jump());
  });

  it.each([{ to: '2025-11-15' }, { to: '2025-11-30', from: '2025-01-01' }])(
    'names the day when the list is not a month and all before it: %o',
    (search) => {
      open(search);
      expect(status()).toMatch(/^Up to Nov (15|30), 2025$/);
    },
  );

  it('is not there without movements, and closes no month when the first day fails', async () => {
    respond('transactions.first-day.$get', { day: null });
    open();
    await waitFor(() => expect(screen.queryByRole('button', { name: m.transactions_go_to_month() })).toBeNull());
    cleanup();

    fail('transactions.first-day.$get', 500, 'internal', 'Broken');
    open();
    const { month } = await openGrid();
    fireEvent.click(month(m.transactions_previous_year()));
    expect(month('January 2025').disabled).toBe(false);
    expect(screen.queryByText('Broken')).toBeNull();
  });
});
