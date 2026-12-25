import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { CardStatementSection } from './card-statement-section';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const STATEMENT = { closedOn: '2026-11-30', dueOn: '2026-12-28', payment: 200, paid: 80, remaining: 120 };
const CYCLE = {
  id: 'card-1',
  name: 'Visa',
  currency: 'EUR',
  statementDay: 30,
  dueDay: 28,
  lastCutOn: '2026-11-30',
  dueOn: '2026-12-28',
  cycleCharges: 64.3,
  statement: STATEMENT as typeof STATEMENT | null,
  statementMissing: false,
};

function renderSection(
  cycle?: Partial<Omit<typeof CYCLE, 'lastCutOn' | 'dueOn'>> & { lastCutOn?: null; dueOn?: null },
) {
  if (cycle)
    respond('card-statements.cycles.$get', [
      { ...CYCLE, id: 'other', name: 'Other' },
      { ...CYCLE, ...cycle },
    ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CardStatementSection cardId="card-1" />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
}

const dates = () => m.statement_cycle({ cut: formatDay('2026-11-30'), due: formatDay('2026-12-28') });

describe('the statement of a credit card', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows what is left to pay, what was paid and the charges of the cycle, and edits it', async () => {
    renderSection({});

    expect(await screen.findByText(formatMoney(120, 'EUR'))).toBeTruthy();
    expect(screen.getByText(dates())).toBeTruthy();
    expect(
      screen.getByText(m.statement_paid_of({ paid: formatMoney(80, 'EUR'), payment: formatMoney(200, 'EUR') })),
    ).toBeTruthy();
    expect(screen.getByText(formatMoney(64.3, 'EUR'))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: m.action_edit() }));
    expect((screen.getByLabelText(m.statement_payment()) as HTMLInputElement).value).toBe('200');
  });

  it('says a statement is paid once nothing is left', async () => {
    renderSection({ statement: { ...STATEMENT, paid: 200, remaining: 0 } });

    expect(await screen.findAllByText(m.statement_paid())).toHaveLength(2);
    expect(screen.queryByText(m.statement_remaining())).toBeNull();
  });

  it('asks for the statement of the last cut and records it with its dates', async () => {
    renderSection({ statement: null, statementMissing: true });

    expect(await screen.findByText(m.statement_missing())).toBeTruthy();
    expect(screen.getByText(dates())).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: m.statement_record() }));
    fireEvent.change(screen.getByLabelText(m.statement_payment()), { target: { value: '150.5' } });
    // happy-dom reads 150 as off the 0.01 step and blocks a click on Save: submit the form itself.
    fireEvent.submit(screen.getByLabelText(m.statement_payment()).closest('form')!);

    await waitFor(() => {
      const sent = calls.find((call) => call.path.endsWith('card-statements.$post'));
      expect(sent?.args[0]).toEqual({
        json: { cardId: 'card-1', payment: 150.5, closedOn: '2026-11-30', dueOn: '2026-12-28' },
      });
    });
  });

  it('keeps an unpaid earlier statement in sight while the last one is missing', async () => {
    renderSection({
      statement: { closedOn: '2026-10-30', dueOn: '2026-11-28', payment: 50, paid: 0, remaining: 50 },
      statementMissing: true,
    });

    expect(
      await screen.findByText(m.statement_previous({ cut: formatDay('2026-10-30'), amount: formatMoney(50, 'EUR') })),
    ).toBeTruthy();
    expect(screen.getByText(m.statement_missing())).toBeTruthy();
  });

  it('explains a card without its days, and still lets the statement be recorded', async () => {
    renderSection({ lastCutOn: null, dueOn: null, statement: null });

    expect(await screen.findByText(m.statement_no_days())).toBeTruthy();
    expect(screen.getByRole('button', { name: m.statement_record() })).toBeTruthy();
  });

  it('shows the error of a failed read', async () => {
    fail('card-statements.cycles.$get', 500, 'internal', 'It broke');
    renderSection();

    expect((await screen.findByRole('alert')).textContent).toBe('It broke');
  });
});
