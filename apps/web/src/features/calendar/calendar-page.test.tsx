import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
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
  default: () => <p>{m.forecast_title()}</p>,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

const FORECAST = {
  currency: 'EUR',
  day: today(),
  periodEnd: today(),
  dailyAverage: 10,
  daysElapsed: 12,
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
      <CalendarPage />
    </QueryClientProvider>,
  );
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

describe('calendar page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('numbers the month forecast between the month and the chosen day (T3)', async () => {
    respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
    respond('calendar.$get', { days: [], due: [] });
    respond('spending.by-category.$get', { currencies: [] });
    respond('transactions.$get', []);
    respond('spending.forecast.$get', FORECAST);
    renderPage();

    expect(await screen.findByText(m.forecast_hint())).toBeTruthy();
    expect(await screen.findByText(m.forecast_title())).toBeTruthy();
    expect(calls.some((call) => call.path === 'api.spending.forecast.$get')).toBe(true);

    const titles = headings();
    expect(titles[0]).toMatch(/^01/);
    expect(titles[1]).toBe(`02${m.calendar_forecast()}`);
    expect(titles[2]).toBe(`03${formatDay(today())}`);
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
    expect(headings().at(-1)).toBe(`03${formatDay(today())}`);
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
});
