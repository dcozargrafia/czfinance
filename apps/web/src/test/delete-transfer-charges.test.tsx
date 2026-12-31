import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransfersPage } from '#/features/transfers/transfers-page';
import type { Transfer } from '#/features/transfers/transfers-api';
import { m } from '#/shared/i18n';
import { queryKeys } from '#/shared/query-keys';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('@tanstack/react-router', () => ({ useRouter: () => idleRouter }));
vi.mock('#/features/transfers/new-transfer-dialog', () => ({
  NewTransferDialog: () => null,
  TransferForm: () => null,
}));

const TRANSFER: Transfer = {
  id: 'transfer',
  type: 'own_other_bank',
  from: { type: 'product', id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  to: { type: 'product', id: 'p2', name: 'Ahorro', bankName: 'Santander', last4: '2001' },
  sentAmount: 200,
  sentCurrency: 'EUR',
  receivedAmount: 200,
  receivedCurrency: 'EUR',
  fee: null,
  fxDifference: null,
  note: null,
  converted: true,
  fromInbox: false,
  bankCharges: { inbox: 0, lost: 0 },
  recurringTransferId: null,
  reopensDueOn: null,
  sentAt: '2026-11-20T00:00:00.000Z',
  receivedAt: '2026-11-20T00:00:00.000Z',
};

/** Presses Delete on the only transfer of the list, up to the question it asks. */
async function askToDelete(bankCharges: Transfer['bankCharges']) {
  respond('accounts.$get', { banks: [], cashWallets: [] });
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
  respond('transfers.page.$get', { items: [{ ...TRANSFER, bankCharges }], nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransfersPage />
      </AppUiStrings>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Openbank.*Santander/ }));
  fireEvent.click(await screen.findByRole('button', { name: m.action_delete() }));
  return { invalidate, question: screen.getByRole('alertdialog').textContent };
}

describe('deleting a transfer says where its bank charges go (#211)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it.each([
    [{ inbox: 1, lost: 0 }, m.transactions_delete_to_inbox()],
    [{ inbox: 2, lost: 0 }, m.transfers_delete_to_inbox_both()],
    [{ inbox: 1, lost: 1 }, m.transfers_delete_to_inbox_one()],
    [{ inbox: 0, lost: 1 }, m.transfers_delete_bank_gone()],
    [{ inbox: 0, lost: 2 }, m.transfers_delete_bank_gone_both()],
  ])('%o', async (bankCharges, hint) => {
    const { question } = await askToDelete(bankCharges);
    expect(question).toContain(`${m.transfers_delete_hint()} ${hint}`);
  });

  it('says nothing about a bank when no charge is behind it', async () => {
    const { question } = await askToDelete({ inbox: 0, lost: 0 });
    expect(question).toContain(m.transfers_delete_hint());
    expect(question).not.toContain(m.transactions_delete_to_inbox());
    expect(question).not.toContain(m.transfers_delete_bank_gone());
  });

  it('reads the inbox again once the charge is back there', async () => {
    respond('transfers.:id.$delete', { id: 'transfer', deleted: true, reopenedOn: null, backInInbox: true });
    const { invalidate } = await askToDelete({ inbox: 1, lost: 0 });
    fireEvent.click(screen.getByRole('button', { name: m.action_delete() }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: [queryKeys.bankSync] }));
  });
});
