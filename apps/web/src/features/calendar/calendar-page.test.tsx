import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { formatDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { CalendarPage } from './calendar-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
// Recharts is a heavy leaf and not the subject: the page test checks where the forecast block sits.
vi.mock('#/features/spending/forecast-chart-graph', () => ({
  default: () => <p>forecast chart</p>,
}));
// The search is a small store here, so choosing a day renders it as the router would.
type Search = { month?: number; day?: string };
const router = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    search: {} as Search,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    navigate: ({ search }: { search: (previous: Search) => Search }) => {
      router.search = search(router.search);
      listeners.forEach((listener) => listener());
    },
  };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => useSyncExternalStore(router.subscribe, () => router.search),
  useNavigate: () => router.navigate,
}));

const FORECAST = {
  currency: 'EUR',
  day: today(),
  periodEnd: today(),
  dailyPace: 10,
  uncountedCardPayments: [],
  history: [{ day: today(), balance: 500 }],
  days: [{ day: today(), balance: 500 }],
  lowest: null,
};

/** What `/spending` says the month spent in EUR. */
const spendingOf = (total: number) => ({ currencies: [{ currency: 'EUR', total, previousTotal: 0, categories: [] }] });

/** The month figure under a label of the summary band. */
const figure = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <div data-page-scroll>
        <CalendarPage />
      </div>
    </QueryClientProvider>,
  );
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

describe('calendar page', () => {
  beforeEach(() => {
    resetApi();
    router.search = {};
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('numbers the chosen day between the month and its forecast (#179)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [], due: [] });
    respond('spending.by-category.$get', { currencies: [] });
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    expect(await screen.findByText(m.forecast_hint())).toBeTruthy();
    expect(await screen.findByText('forecast chart')).toBeTruthy();
    expect(calls.some((call) => call.path === 'api.spending.forecast.$get')).toBe(true);

    const titles = headings();
    expect(titles[0]).toMatch(/^01/);
    expect(titles[1]).toBe(`02${formatDay(today())}`);
    expect(titles[2]).toBe(`03${m.calendar_forecast()}`);
  });

  it('shows the forecast only under a month it reaches (#249)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00') });
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [], due: [] });
    respond('spending.by-category.$get', { currencies: [] });
    respond('transactions.$get', []);
    respond('spending.forecast.$get', { ...FORECAST, day: '2026-12-30', periodEnd: '2027-01-29' });
    const shownIn = async (month: number) => {
      router.search = { month };
      renderPage();
      await waitFor(() => expect(calls.some((call) => call.path === 'api.spending.forecast.$get')).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const shown = headings().some((title) => title?.includes(m.calendar_forecast()));
      cleanup();
      return shown;
    };
    expect([await shownIn(-1), await shownIn(0), await shownIn(1), await shownIn(2)]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    vi.useRealTimers();
  });

  it('keeps the month totals and the chosen day due list (preserve)', async () => {
    const due = {
      id: 'due-1',
      day: today(),
      name: 'Internet',
      amount: 30,
      currency: 'EUR',
      active: true,
      startsOn: today(),
      nextDueOn: today(),
      source: { name: 'Checking', bankName: 'My bank' },
      category: { name: 'Bills' },
    };
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', {
      days: [{ day: today(), currency: 'EUR', spent: 12.5, received: 0 }],
      due: [due],
    });
    respond('spending.by-category.$get', spendingOf(12.5));
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    expect(await screen.findByText('Internet')).toBeTruthy();
    expect(screen.getByText(formatMoney(12.5, 'EUR'))).toBeTruthy();
    expect(screen.getByText(formatSignedAmount('expense', 30, 'EUR'))).toBeTruthy();
    expect(headings()[1]).toBe(`02${formatDay(today())}`);
  });

  it('shows a card payment and an expected income on their day, outside what is due (#177)', async () => {
    const payment = { day: today(), cardId: 'card-1', name: 'Visa', currency: 'EUR', closedOn: '2026-11-30' };
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', {
      days: [],
      due: [],
      cardPayments: [
        { ...payment, dueOn: today(), remaining: 120 },
        { ...payment, cardId: 'card-2', name: 'Master', dueOn: today(), remaining: null },
      ],
      incomes: [{ day: today(), id: 'income-1', name: 'Salary', currency: 'EUR', amount: 1800 }],
    });
    respond('spending.by-category.$get', spendingOf(0));
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    expect(await screen.findByText(m.card_payment_pending({ card: 'Visa' }))).toBeTruthy();
    expect(screen.getByText(formatMoney(120, 'EUR'))).toBeTruthy();
    expect(screen.getByText(m.card_payment_pending({ card: 'Master' }))).toBeTruthy();
    expect(screen.getByText(m.card_payment_missing())).toBeTruthy();
    expect(screen.getByText('Salary')).toBeTruthy();
    expect(screen.getByText(formatSignedAmount('income', 1800, 'EUR'))).toBeTruthy();
    expect(figure(m.calendar_due())).toBe(formatMoney(0, 'EUR'));
    expect(figure(m.overview_received())).toBe(formatMoney(0, 'EUR'));
    expect(screen.getByText(m.calendar_card_payments_note())).toBeTruthy();
  });

  it('counts only the month share of a purchase in installments, and says so (#168)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [{ day: today(), currency: 'EUR', spent: 1200, received: 0 }], due: [] });
    respond('spending.by-category.$get', spendingOf(100));
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    await waitFor(() => expect(figure(m.overview_spent())).toBe(formatMoney(100, 'EUR')));
    expect(await screen.findByText(m.calendar_installments_note())).toBeTruthy();
    expect(calls.find((call) => call.path === 'api.spending.by-category.$get')?.args).toEqual([
      { query: { month: today().slice(0, 7) } },
    ]);
    // The day still shows what moved on it.
    expect(screen.getByRole('button', { name: new RegExp(formatDay(today())) }).getAttribute('aria-label')).toContain(
      formatMoney(1200, 'EUR'),
    );
  });

  it('says nothing about installments in a month without them, whatever another currency spread (#168)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', {
      days: [
        { day: today(), currency: 'EUR', spent: 40, received: 0 },
        { day: today(), currency: 'USD', spent: 600, received: 0 },
      ],
      due: [],
    });
    respond('spending.by-category.$get', {
      currencies: [...spendingOf(40).currencies, { currency: 'USD', total: 50, previousTotal: 0, categories: [] }],
    });
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    await waitFor(() => expect(figure(m.overview_spent())).toBe(formatMoney(40, 'EUR')));
    expect(screen.queryByText(m.calendar_installments_note())).toBeNull();
  });

  it('shows no spent figure when the spending read fails (#168)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [{ day: today(), currency: 'EUR', spent: 40, received: 0 }], due: [] });
    fail('spending.by-category.$get', 500, 'internal', 'Spending is down');
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe('Spending is down');
    expect(figure(m.overview_spent())).toBe('—');
  });

  describe('choosing a day on a phone (#179)', () => {
    const scrollBy = vi.fn();
    const cells = () => screen.getAllByRole('button', { pressed: false });
    /** Only layout is faked: the page shows 65-779 and the grid ends at 820, as on a 390x844 phone. */
    const onScreen = ({ phone = true, reducedMotion = false } = {}) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('motion') ? reducedMotion : phone }));
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const isPage = this.hasAttribute('data-page-scroll');
        return { top: isPage ? 65 : 484, bottom: isPage ? 779 : 820 } as DOMRect;
      });
      Element.prototype.scrollBy = scrollBy;
    };

    beforeEach(() => {
      respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
      respond('calendar.$get', { days: [], due: [] });
      respond('spending.by-category.$get', { currencies: [] });
      respond('transactions.$get', []);
      respond('spending.forecast.$get', FORECAST);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('scrolls to its detail once it is on the page', async () => {
      onScreen();
      router.search = { month: -1 };
      renderPage();
      expect(headings()).toHaveLength(1);
      scrollBy.mockImplementation(() => expect(headings()).toHaveLength(2));

      fireEvent.click(cells()[0]!);
      await waitFor(() => expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 353, behavior: 'smooth' }));
    });

    it('scrolls to today too, chosen by default on entering', () => {
      onScreen({ reducedMotion: true });
      renderPage();
      expect(scrollBy).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { pressed: true }));
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 353, behavior: 'instant' });
    });

    it('does not move the page for a day that comes from the URL', async () => {
      onScreen();
      router.search = { day: `${today().slice(0, 7)}-01` };
      renderPage();
      await screen.findByText(m.calendar_day_empty());
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it('does not move the page on a wide screen, where the cells have the amounts', () => {
      onScreen({ phone: false });
      renderPage();
      fireEvent.click(cells()[0]!);
      expect(headings()[1]).not.toBe(`02${formatDay(today())}`);
      expect(scrollBy).not.toHaveBeenCalled();
    });
  });

  it('shows a day with more back than spent, as spending below zero and not as income (#253)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [{ day: today(), currency: 'EUR', spent: -30, received: 0 }], due: [] });
    respond('spending.by-category.$get', spendingOf(-30));
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    const cell = await screen.findByRole('button', {
      name: `${formatDay(today())}, ${m.overview_spent()} ${formatMoney(-30, 'EUR')}`,
    });
    expect(cell.textContent).toContain('+30');
    expect(cell.querySelector('.text-income, .bg-income')).toBeNull();
    await waitFor(() => expect(figure(m.overview_spent())).toBe(formatMoney(-30, 'EUR')));
  });
});
