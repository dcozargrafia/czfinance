import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { resetApi } from '#/test/fake-api';
import { PendingCardPayments } from './pending-card-payments';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The transfer form has its own suite: here it only says which source it would pay, and how much.
vi.mock('#/features/transfers/new-transfer-dialog', () => ({
  NewTransferDialog: ({
    trigger,
    defaultTo,
    owed,
  }: {
    trigger: React.ReactNode;
    defaultTo: { type: string; id: string };
    owed: { amount: number; currency: string };
  }) => (
    <div
      data-testid="transfer"
      data-to={`${defaultTo.type}:${defaultTo.id}`}
      data-owed={`${owed.amount} ${owed.currency}`}
    >
      {trigger}
    </div>
  ),
}));

const CYCLE = {
  id: 'card-1',
  name: 'Visa',
  currency: 'EUR',
  statementDay: 30,
  dueDay: 28,
  lastCutOn: '2026-11-30',
  dueOn: '2026-12-28',
  cycleCharges: 0,
  payments: [],
  statement: null,
  statementMissing: true,
};

const show = (payment: { closedOn: string; dueOn: string; remaining: number | null }) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PendingCardPayments items={[{ cycle: CYCLE, payment }]} />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );

describe('the card payments that wait (#177)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(cleanup);

  it('pays one with a transfer to the card', () => {
    show({ closedOn: '2026-11-30', dueOn: '2026-12-28', remaining: 120 });
    expect(screen.getByText(`${formatDay('2026-12-28')} / ${formatMoney(120, 'EUR')}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: m.card_payment_pay() })).toBeTruthy();
    expect(screen.getByTestId('transfer').dataset.to).toBe('card:card-1');
    expect(screen.getByTestId('transfer').dataset.owed).toBe('120 EUR');
  });

  it('asks for the statement when it is missing, with the dates already set', () => {
    show({ closedOn: '2026-11-30', dueOn: '2026-12-28', remaining: null });
    expect(screen.getByText(formatDay('2026-12-28'), { exact: false })).toBeTruthy();
    const status = screen.getByText(m.card_payment_missing()).closest<HTMLElement>('[data-slot="status"]');
    expect(status?.dataset.kind).toBe('warning');
    fireEvent.click(screen.getByRole('button', { name: m.statement_record() }));
    expect((screen.getByLabelText(m.statement_closed_on()) as HTMLInputElement).value).toBe('2026-11-30');
    expect((screen.getByLabelText(m.statement_due_on()) as HTMLInputElement).value).toBe('2026-12-28');
  });
});
