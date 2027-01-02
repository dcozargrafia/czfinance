import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransactionDetailDialog } from '#/features/transactions/transaction-detail-dialog';
import type { Transaction } from '#/features/transactions/transactions-api';
import { m } from '#/shared/i18n';
import { queryKeys } from '#/shared/query-keys';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));

const MOVEMENT: Transaction = {
  id: 'tx',
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  category: { id: 'food', name: 'Comida', system: false },
  title: 'Compra',
  description: null,
  installmentMonths: null,
  excluded: false,
  refund: false,
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt: '2026-11-20T12:00:00.000Z',
};

/** Opens the movement and presses Delete, up to the question it asks. */
function askToDelete(bankCharge: Transaction['bankCharge']) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransactionDetailDialog transaction={{ ...MOVEMENT, bankCharge }} trigger={<button>open</button>} />
      </AppUiStrings>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText('open'));
  fireEvent.click(screen.getByRole('button', { name: m.action_delete() }));
  return { invalidate, question: screen.getByRole('alertdialog').textContent };
}

/** Opens the movement and reads the row of its details that has the bank's text. */
function bankText(statementFullText: string | null) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransactionDetailDialog transaction={{ ...MOVEMENT, statementFullText }} trigger={<button>open</button>} />
      </AppUiStrings>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText('open'));
  return screen.queryByText(m.label_bank_text())?.nextElementSibling?.textContent ?? null;
}

describe('a movement whose bank text is longer than a title (#271)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('says all of it in its details', () => {
    expect(bankText('Compra and the rest')).toBe('Compra and the rest');
  });

  it('has no line for it when the title is the whole text', () => {
    expect(bankText(null)).toBeNull();
  });
});

describe('deleting a movement says where its bank charge goes (#207)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('back to the inbox, which is read again after deleting', async () => {
    respond('transactions.:id.$delete', { id: 'tx', deleted: true, reopenedOn: null, backInInbox: true });
    const { invalidate, question } = askToDelete('inbox');
    expect(question).toContain(m.transactions_delete_to_inbox());
    fireEvent.click(screen.getByRole('button', { name: m.action_delete() }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: [queryKeys.bankSync] }));
  });

  it('nowhere, when its bank is no longer connected', () => {
    const { question } = askToDelete('lost');
    expect(question).toContain(m.transactions_delete_bank_gone());
    expect(question).not.toContain(m.transactions_delete_to_inbox());
  });

  it('nothing about a bank, when it did not come from the inbox', () => {
    const { question } = askToDelete(null);
    expect(question).not.toContain(m.transactions_delete_to_inbox());
    expect(question).not.toContain(m.transactions_delete_bank_gone());
  });
});
