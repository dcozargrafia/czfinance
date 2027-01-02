import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, Outlet, RouterProvider, createRootRoute, createRoute } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { CalendarPage } from '#/features/calendar/calendar-page';
import { TransactionsPage } from '#/features/transactions/transactions-page';
import { getRouter } from '#/router';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { PageScroll } from '#/shared/ui/page-scroll';
import { resetApi, respond } from '#/test/fake-api';

// Only the server runtime has a request to read it from.
vi.mock('#/shared/page-nonce', () => ({ pageNonce: () => undefined }));

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/spending/forecast-chart-graph', () => ({ default: () => null }));

// The app's own router over a few of its pages: the options under test are the real ones.
vi.mock('#/routeTree.gen', () => {
  const root = createRootRoute();
  const app = createRoute({
    getParentRoute: () => root,
    id: '_app',
    component: () => (
      <AppUiStrings>
        <PageScroll>
          <Outlet />
        </PageScroll>
      </AppUiStrings>
    ),
  });
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => app, path, component });
  return {
    routeTree: root.addChildren([
      app.addChildren([
        page('/spending', () => <Link to="/transactions">an amount</Link>),
        page('/transactions', () => <TransactionsPage />),
        page('/calendar', CalendarPage),
        page('/recurring', () => (
          <section id="expected-incomes">
            <Link to="/transactions">an income</Link>
          </section>
        )),
      ]),
    ]),
  };
});

/** No layout runs here, so the test plays the browser: how far the page can scroll, and who hears it grow. */
let furthest = Infinity;
let grown: (() => void)[] = [];

const area = () => document.querySelector<HTMLElement>('[data-page-scroll]')!;

async function openAt(path: string) {
  window.history.pushState(null, '', path);
  const router = getRouter();
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(area()).toBeTruthy());
  await waitFor(() => expect(router.state.status).toBe('idle'));
  return router;
}

function scrollTo(top: number) {
  area().scrollTop = top;
  fireEvent.scroll(area());
}

function growTo(value: number) {
  furthest = value;
  grown.forEach((tell) => tell());
}

/** Leaves a scrolled page through its link, then goes back to it while `short` is all it can scroll. */
async function leaveAndReturn(short: number) {
  const router = await openAt('/spending');
  scrollTo(700);
  fireEvent.click(screen.getByText('an amount'));
  await screen.findByRole('searchbox');
  furthest = short;
  act(() => router.history.back());
  await screen.findByText('an amount');
  await waitFor(() => expect(area().scrollTop).toBe(Math.min(short, 700)));
}

describe('where a page starts (#270)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    furthest = Infinity;
    grown = [];
    window.scrollTo = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          grown.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    let top = 0;
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => (top = Math.min(top, furthest)));
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => (top = Math.min(value, furthest)));
    vi.spyOn(Element.prototype, 'scrollTo').mockImplementation((to) => {
      top = (to as ScrollToOptions).top ?? 0;
    });
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('transactions.page.$get', { items: [], nextCursor: null });
    respond('categories.$get', []);
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [], due: [] });
    respond('spending.by-category.$get', { currencies: [] });
    respond('transactions.$get', []);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens a link at the top of its page', async () => {
    await openAt('/spending');
    scrollTo(700);
    fireEvent.click(screen.getByText('an amount'));
    await screen.findByRole('searchbox');
    await waitFor(() => expect(area().scrollTop).toBe(0));
  });

  it('goes back to where the reader was', () => leaveAndReturn(Infinity));

  it('gets there as the data comes, when the page returned to is still short', async () => {
    await leaveAndReturn(100);
    growTo(400);
    expect(area().scrollTop).toBe(400);
    growTo(2000);
    expect(area().scrollTop).toBe(700);
  });

  // The click alone is a screen reader pressing "See more" under a list shorter than it was.
  it.each(['wheel', 'click'] as const)('stops there once the reader uses the page: %s', async (use) => {
    await leaveAndReturn(100);
    fireEvent[use](area());
    growTo(2000);
    expect(area().scrollTop).toBe(100);
  });

  it('keeps the place when the page is reloaded again before its data comes (#284)', async () => {
    await leaveAndReturn(100);
    // The step down it could take so far: the browser tells of it like of any other scroll.
    fireEvent.scroll(area());
    window.dispatchEvent(new Event('pagehide'));
    cleanup();
    grown = [];
    render(<RouterProvider router={getRouter()} />);
    await screen.findByText('an amount');
    growTo(2000);
    expect(area().scrollTop).toBe(700);
  });

  it('goes back to another list of the same page after a reload (#283)', async () => {
    const router = await openAt('/transactions');
    scrollTo(700);
    await act(() => router.navigate({ to: '/transactions', search: { to: '2025-11-30' } }));
    await waitFor(() => expect(area().scrollTop).toBe(0));
    window.dispatchEvent(new Event('pagehide'));
    cleanup();
    grown = [];
    const reloaded = getRouter();
    render(<RouterProvider router={reloaded} />);
    await screen.findByRole('searchbox');

    furthest = 100;
    act(() => reloaded.history.back());
    await waitFor(() => expect(reloaded.state.resolvedLocation?.search).toEqual({}));
    growTo(2000);
    expect(area().scrollTop).toBe(700);
  });

  describe('a link to a section (#255)', () => {
    let shown: string[] = [];
    beforeEach(() => {
      shown = [];
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        shown.push(this.id);
      });
    });

    it('keeps the section in place while what is above it loads, until the reader uses the page', async () => {
      await openAt('/recurring#expected-incomes');
      shown = [];
      growTo(2000);
      growTo(3000);
      expect(shown).toEqual(['expected-incomes', 'expected-incomes']);
      fireEvent.wheel(area());
      growTo(4000);
      expect(shown).toHaveLength(2);
    });

    it('returns to where the reader left the page, not to the section', async () => {
      const router = await openAt('/recurring#expected-incomes');
      fireEvent.wheel(area());
      scrollTo(700);
      fireEvent.click(screen.getByText('an income'));
      await screen.findByRole('searchbox');
      furthest = 100;
      act(() => router.history.back());
      await screen.findByText('an income');
      await waitFor(() => expect(area().scrollTop).toBe(100));
      shown = [];
      growTo(2000);
      expect(area().scrollTop).toBe(700);
      expect(shown).toEqual([]);
    });
  });

  it('stays still when a filter of Movements changes', async () => {
    const router = await openAt('/transactions');
    scrollTo(300);
    fireEvent.click(screen.getByRole('radio', { name: m.label_expense() }));
    await waitFor(() => expect(router.state.resolvedLocation?.search).toEqual({ type: 'expense' }));
    expect(area().scrollTop).toBe(300);
  });

  it('stays still when the month of the calendar changes', async () => {
    const router = await openAt('/calendar');
    scrollTo(300);
    fireEvent.click(screen.getByRole('button', { name: m.calendar_next_month() }));
    await waitFor(() => expect(router.state.resolvedLocation?.search).toEqual({ month: 1 }));
    expect(area().scrollTop).toBe(300);
  });
});
