import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { OverviewPage } from './overview-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
// The movement row has its own suite; here it only names the row so the page's cap is countable.
vi.mock('#/features/transactions/transaction-row', () => ({
  TransactionRow: ({ transaction }: { transaction: { id: string; title: string } }) => <li>{transaction.title}</li>,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search }: { children?: ReactNode; to: string; search?: Record<string, string> }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to}>{children}</a>
  ),
}));

const BALANCES = {
  accounts: [
    {
      ref: { type: 'product', id: 'product-1' },
      name: 'Checking',
      bankName: 'Openbank',
      currency: 'EUR',
      balance: 1000,
    },
  ],
  creditCards: [
    {
      ref: { type: 'card', id: 'card-1' },
      name: 'Visa',
      currency: 'EUR',
      total: 200,
      available: 800,
      debts: [{ currency: 'EUR', amount: 200 }],
    },
  ],
  inTransit: [],
};

const category = (categoryId: string, name: string, amount: number, average: number | null) => ({
  categoryId,
  name,
  icon: null,
  color: 'moss',
  amount,
  average,
  earlierAmounts: [],
});

/** Food is close to its limit, Gifts is far above its average, Home is as usual. */
const HISTORY = {
  month: '2026-12',
  earlierMonths: ['2026-11'],
  currencies: [
    {
      currency: 'EUR',
      total: { amount: 500, average: 640, earlierAmounts: [640] },
      categories: [
        category('cat-gifts', 'Gifts', 220, 41),
        category('cat-food', 'Food', 150, 170),
        category('cat-home', 'Home', 130, 125),
      ],
    },
  ],
};

const SPENDING = {
  month: '2026-12',
  previousMonth: '2026-11',
  currencies: [{ currency: 'EUR', total: 500, previousTotal: 640, categories: [] }],
};

const BUDGETS = [
  { id: 'b-1', categoryId: 'cat-food', currency: 'EUR', limit: 180, spent: 150, left: 30, ratio: 0.83, close: true },
];

const TRANSACTIONS = Array.from({ length: 7 }, (_, index) => ({
  id: `tx-${index + 1}`,
  title: `Movement ${index + 1}`,
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OverviewPage />
    </QueryClientProvider>,
  );
}

function answer(overrides?: { spending?: unknown; history?: unknown; budgets?: unknown; transactions?: unknown[] }) {
  respond('settings.$get', { settings: { primaryCurrency: 'EUR' } });
  respond('balances.$get', BALANCES);
  respond('bank-sync.inbox.count.$get', { pending: 0 });
  respond('recurring-expenses.$get', []);
  respond('recurring-transfers.$get', []);
  respond('card-statements.cycles.$get', []);
  respond('incomes.$get', []);
  respond('transactions.summary.$get', []);
  respond('transactions.$get', overrides?.transactions ?? TRANSACTIONS);
  respond('spending.by-category.$get', overrides?.spending ?? SPENDING);
  respond('spending.history.$get', overrides?.history ?? HISTORY);
  respond('budgets.$get', overrides?.budgets ?? BUDGETS);
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

/** The whole text of the band's figure with this label. */
const figure = (label: string) => screen.getByText(label).closest('div')!.textContent;

/** Waits for the band: until the spending settles its amounts are hidden zeros. */
const spentSettled = (amount: number) =>
  waitFor(() => expect(figure(m.overview_spent())).toContain(formatMoney(amount, 'EUR')));

function previousMonth(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

const enMonth = (month: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en', options).format(new Date(`${month}-01T12:00`));

const currentMonth = () => today().slice(0, 7);

describe('overview page', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // happy-dom computes no layout, so these pin the cause: the 12-column grid exists only while both
  // halves render. A lone half inside it, with no column span, would take one column of twelve.
  const accountsGrid = (half: HTMLElement) => half.closest<HTMLElement>('.gap-10')!;

  it('splits the accounts section into a 12-column grid only when both halves render', async () => {
    answer();
    renderPage();

    const checking = await screen.findByText('Checking');
    expect(screen.getByText(m.overview_cards())).toBeTruthy();
    expect(accountsGrid(checking).className).toContain('lg:grid-cols-12');
  });

  it('renders no credit-card half when the user has no credit cards, and the accounts take the full width (S12)', async () => {
    answer();
    respond('balances.$get', { ...BALANCES, creditCards: [] });
    renderPage();

    const checking = await screen.findByText('Checking');
    expect(screen.queryByText(m.overview_cards())).toBeNull();
    expect(accountsGrid(checking).className).not.toContain('lg:grid-cols-12');
  });

  it('renders no accounts half when the user has only credit cards, and the cards take the full width (S12)', async () => {
    answer();
    respond('balances.$get', { ...BALANCES, accounts: [] });
    renderPage();

    const cards = await screen.findByText(m.overview_cards());
    expect(screen.queryByText('Checking')).toBeNull();
    expect(accountsGrid(cards).className).not.toContain('lg:grid-cols-12');
  });

  it('reads the sections in order with the short titles (S10, S11)', async () => {
    answer();
    renderPage();

    expect(await screen.findByText('Food')).toBeTruthy();
    expect(headings()).toEqual([
      `01${m.overview_total_balance()}`,
      `02${m.overview_watch()}`,
      `03${m.overview_accounts()}`,
      `04${m.overview_latest()}`,
    ]);

    setLocale('es', { reload: false });
    expect([m.overview_watch(), m.overview_accounts(), m.overview_latest()]).toEqual([
      'Para mirar',
      'Cuentas',
      'Últimos movimientos',
    ]);
  });

  it('asks for and shows at most five recent movements (S8)', async () => {
    answer();
    renderPage();

    expect(await screen.findByText('Movement 1')).toBeTruthy();
    const limit = (
      calls.find((call) => call.path.endsWith('transactions.$get'))?.args[0] as {
        query?: { limit?: number };
      }
    )?.query?.limit;
    expect(limit).toBe(5);
    expect(screen.getAllByText(/^Movement \d+$/)).toHaveLength(5);
  });

  it('keeps the latest movements section with an inline alert when its query fails (R3-001)', async () => {
    answer();
    fail('transactions.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(m.error_load());
    expect(headings()).toEqual([
      `01${m.overview_total_balance()}`,
      `02${m.overview_watch()}`,
      `03${m.overview_accounts()}`,
      `04${m.overview_latest()}`,
    ]);
    expect(screen.queryByText(/^Movement \d+$/)).toBeNull();
  });

  it('keeps To confirm with an inline alert when due recurring expenses fail (R3-001)', async () => {
    answer();
    fail('recurring-expenses.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(m.error_load());
    expect(headings()).toContain(`02${m.overview_pending()}`);
  });

  it('keeps To confirm with an inline alert when recurring transfers fail (R3-001)', async () => {
    answer();
    fail('recurring-transfers.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(m.error_load());
    expect(headings()).toContain(`02${m.overview_pending()}`);
  });

  it('shows an inline alert instead of hiding the inbox link when its count fails (R3-001)', async () => {
    answer();
    fail('bank-sync.inbox.count.$get', 500, 'internal', m.error_load());
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(m.error_load());
    expect(screen.getByText(m.overview_total_balance())).toBeTruthy();
  });

  it('lists exactly the categories that need a look, each with its reason', async () => {
    answer();
    renderPage();

    const gifts = (await screen.findByText('Gifts')).closest('li')!;
    expect(gifts.textContent).toContain(formatMoney(220, 'EUR'));
    expect(gifts.textContent).toContain(`${m.spending_average()} ${formatMoney(41, 'EUR')}`);
    expect(gifts.textContent).toContain(m.overview_watch_above({ amount: formatMoney(179, 'EUR') }));

    const food = screen.getByText('Food').closest('li')!;
    expect(food.textContent).toContain(`${m.budgets_monthly()} ${formatMoney(180, 'EUR')}`);
    expect(food.textContent).toContain(m.overview_watch_left({ amount: formatMoney(30, 'EUR') }));

    expect(screen.queryByText('Home')).toBeNull();
  });

  it('says how far a category is over its budget', async () => {
    answer({ budgets: [{ ...BUDGETS[0], limit: 100, left: -50, ratio: 1.5 }] });
    renderPage();

    const food = (await screen.findByText('Food')).closest('li')!;
    expect(food.textContent).toContain(`${m.budgets_over()} ${formatMoney(50, 'EUR')}`);
  });

  it('opens a category on /spending over the same twelve months its average covers', async () => {
    answer();
    renderPage();

    const link = (await screen.findByText('Gifts')).closest('a')!;
    expect(link.getAttribute('href')).toBe('/spending?months=12&category=cat-gifts&currency=EUR');
    const query = calls.find((call) => call.path.endsWith('spending.history.$get'))?.args[0];
    expect(query).toEqual({ query: { months: 12 } });
  });

  it('says so when nothing needs a look', async () => {
    answer({ history: { ...HISTORY, currencies: [] }, budgets: [] });
    renderPage();

    expect(await screen.findByText(m.overview_watch_empty())).toBeTruthy();
  });

  it('shows an alert, not "nothing to watch", when the budgets fail to load', async () => {
    answer();
    fail('budgets.$get', 500, 'internal', m.error_load());
    renderPage();

    expect((await screen.findByRole('alert')).textContent).toBe(m.error_load());
    expect(screen.queryByText(m.overview_watch_empty())).toBeNull();
  });

  it('shows the spending of /spending beside the usual month, and the net that follows from it', async () => {
    answer();
    // The movements hold a whole purchase in installments; the month only owes its share.
    respond('transactions.summary.$get', [
      { type: 'income', currency: 'EUR', amount: 2000 },
      { type: 'expense', currency: 'EUR', amount: 1100 },
    ]);
    renderPage();

    await screen.findByText('Checking');
    await spentSettled(500);
    await waitFor(() =>
      expect(figure(m.overview_spent())).toContain(m.overview_usual({ amount: formatMoney(640, 'EUR') })),
    );
    // An unfinished month is not compared with a complete one.
    expect(figure(m.overview_spent())).not.toContain('▼');
    expect(figure(m.label_net())).toContain(formatMoney(1500, 'EUR'));
  });

  it('shows no average without earlier months', async () => {
    const [block] = HISTORY.currencies;
    answer({
      history: {
        ...HISTORY,
        earlierMonths: [],
        currencies: [
          {
            ...block,
            total: { ...block!.total, average: null },
            categories: block!.categories.map((row) => ({ ...row, average: null })),
          },
        ],
      },
      budgets: [],
    });
    renderPage();

    expect(await screen.findByText(m.overview_watch_empty())).toBeTruthy();
    await spentSettled(500);
    expect(screen.queryByText(/You usually spend/)).toBeNull();
  });

  it('keeps each currency apart, with its own spending, average and list', async () => {
    answer({
      spending: {
        ...SPENDING,
        currencies: [...SPENDING.currencies, { currency: 'COP', total: 900000, previousTotal: 0, categories: [] }],
      },
      history: {
        ...HISTORY,
        currencies: [
          ...HISTORY.currencies,
          {
            currency: 'COP',
            total: { amount: 900000, average: 500000, earlierAmounts: [500000] },
            categories: [category('cat-food', 'Food', 900000, 500000)],
          },
        ],
      },
    });
    renderPage();

    const others = await screen.findByRole('list', { name: m.overview_spent_other_currencies() });
    await waitFor(() => expect(others.textContent).toContain(m.overview_usual({ amount: formatMoney(500000, 'COP') })));
    expect(others.textContent).toContain(formatMoney(900000, 'COP'));
    const cop = await screen.findByRole('list', { name: 'COP' });
    // The limit on Food is in euros, so in pesos it follows its average.
    expect(cop.textContent).toContain(m.overview_watch_above({ amount: formatMoney(400000, 'COP') }));
    expect(screen.getByRole('list', { name: 'EUR' }).textContent).not.toContain('COP');
  });

  it('shows a past month against the one before it, with no average and nothing to watch', async () => {
    answer();
    const twoBefore = previousMonth(previousMonth(currentMonth()));
    respond(
      'spending.by-category.$get',
      { ...SPENDING, currencies: [{ currency: 'EUR', total: 640, previousTotal: 0, categories: [] }] },
      (args) => (args[0] as { query: { month?: string } }).query.month === twoBefore,
    );
    renderPage();

    expect(await screen.findByText('Gifts')).toBeTruthy();
    expect(screen.getByText(enMonth(currentMonth(), { month: 'long', year: 'numeric' }))).toBeTruthy();
    expect(screen.getByRole('button', { name: m.spending_next_month() }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: m.spending_previous_month() }));

    const previous = previousMonth(currentMonth());
    expect(await screen.findByText(enMonth(previous, { month: 'long', year: 'numeric' }))).toBeTruthy();
    await waitFor(() => expect(figure(m.overview_spent())).toContain(`−${formatMoney(140, 'EUR')}`));
    expect(screen.queryByText(/You usually spend/)).toBeNull();
    expect(headings()).toEqual([
      `01${m.overview_total_balance()}`,
      `02${m.overview_accounts()}`,
      `03${m.overview_latest()}`,
    ]);
    const months = calls
      .filter((call) => call.path.endsWith('spending.by-category.$get'))
      .map((call) => (call.args[0] as { query?: { month?: string } } | undefined)?.query?.month);
    expect(months).toContain(previous);
  });

  /** A payday with nothing spent yet: the API sends no block for a currency that spent nothing in the month. */
  function answerMonthWithoutSpending(emptyMonth: string) {
    const isMonth = (month: string) => (args: unknown[]) =>
      ((args[0] as { query: { month?: string } }).query.month ?? currentMonth()) === month;
    const before = previousMonth(emptyMonth);
    answer({ spending: { ...SPENDING, currencies: [] } });
    respond(
      'spending.by-category.$get',
      { ...SPENDING, currencies: [{ currency: 'EUR', total: 1300, previousTotal: 0, categories: [] }] },
      isMonth(before),
    );
    respond('transactions.summary.$get', [{ type: 'income', currency: 'EUR', amount: 2400 }]);
  }

  it('compares the net with what the month before really spent when this one has spent nothing', async () => {
    answerMonthWithoutSpending(currentMonth());
    renderPage();

    await waitFor(() => expect(figure(m.label_net())).toContain(`▲ +${formatMoney(1300, 'EUR')}`));
    expect(figure(m.overview_spent())).toContain(formatMoney(0, 'EUR'));
  });

  it('compares a past month that spent nothing with what the month before it really spent', async () => {
    answerMonthWithoutSpending(previousMonth(currentMonth()));
    renderPage();

    await screen.findByText('Checking');
    fireEvent.click(screen.getByRole('button', { name: m.spending_previous_month() }));

    await waitFor(() => expect(figure(m.overview_spent())).toContain(`▼ −${formatMoney(1300, 'EUR')}`));
    expect(figure(m.label_net())).toContain(`▲ +${formatMoney(1300, 'EUR')}`);
  });

  it('explains the installments under the figures, only in the months that have them', async () => {
    answer();
    const previous = previousMonth(currentMonth());
    // The current month holds a whole purchase of 600 of which it owes 100; the one before has none.
    const summaryOf = (month: string, amount: number) =>
      respond('transactions.summary.$get', [{ type: 'expense', currency: 'EUR', amount }], (args) =>
        (args[0] as { query: { from: string } }).query.from.startsWith(month),
      );
    summaryOf(currentMonth(), 1000);
    summaryOf(previous, 500);
    renderPage();

    expect(await screen.findByText(m.overview_installments_note())).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: m.spending_previous_month() }));
    await waitFor(() => expect(screen.queryByText(m.overview_installments_note())).toBeNull());
    await spentSettled(500);
  });

  it('explains the installments of a past month too', async () => {
    answer();
    const previous = previousMonth(currentMonth());
    respond('transactions.summary.$get', [{ type: 'expense', currency: 'EUR', amount: 500 }]);
    respond('transactions.summary.$get', [{ type: 'expense', currency: 'EUR', amount: 400 }], (args) =>
      (args[0] as { query: { from: string } }).query.from.startsWith(previous),
    );
    renderPage();

    await screen.findByText('Checking');
    await spentSettled(500);
    expect(screen.queryByText(m.overview_installments_note())).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: m.spending_previous_month() }));
    expect(await screen.findByText(m.overview_installments_note())).toBeTruthy();
  });
});
