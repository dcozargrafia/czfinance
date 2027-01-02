import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { TransactionRow } from '#/features/transactions/transaction-row';
import type { Transaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { formatSignedAmount } from '#/shared/money';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));

const movement = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'income',
  amount: 30,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  category: { id: 'clothes', name: 'Clothes', system: false },
  title: 'Zara',
  description: null,
  installmentMonths: null,
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt: '2026-12-01T10:00:00.000Z',
  excluded: false,
  refund: true,
  ...over,
});

function renderRow(over: Partial<Transaction> = {}) {
  respond('accounts.$get', { banks: [], cashWallets: [] });
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ul>
        <TransactionRow transaction={movement(over)} />
      </ul>
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
  return screen.getByRole('button');
}

const amountOf = (container: HTMLElement) =>
  [...container.querySelectorAll('span')].find(
    (span) =>
      span.className.includes('font-medium') && span.textContent?.includes(formatSignedAmount('income', 30, 'EUR')),
  )!;

describe('a refund in a list and in its detail (#253)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(cleanup);

  it('keeps its plus in ink, with a badge, and is never called income', () => {
    const row = renderRow();
    const amount = amountOf(row);
    expect(amount.className).toContain('text-ink');
    expect(amount.className).not.toContain('text-income');
    expect(amount.textContent).toContain(`${m.transactions_refund_badge()}: `);
    expect(row.textContent).not.toContain(m.label_income());
    expect(screen.getByText(m.transactions_refund_badge(), { selector: '[data-slot="badge"]' })).toBeTruthy();
  });

  it('shows both badges when it does not count either', () => {
    const row = renderRow({ excluded: true });
    expect(amountOf(row).className).toContain('text-muted-foreground');
    expect(row.querySelectorAll('[data-slot="badge"]')).toHaveLength(2);
  });

  it('leaves a plain income green and without the badge', () => {
    const row = renderRow({ refund: false });
    expect(amountOf(row).className).toContain('text-income');
    expect(row.querySelector('[data-slot="badge"]')).toBeNull();
  });

  it('opens its detail with the focus on the sheet, not on Delete (#255)', async () => {
    const row = renderRow();
    row.focus();
    fireEvent.click(row);
    const sheet = await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: m.action_delete() })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(sheet));
  });
});
