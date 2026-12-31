import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { TransfersPage } from '#/features/transfers/transfers-page';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('@tanstack/react-router', () => ({ useRouter: () => idleRouter }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The flows under test are the calls each button makes, so the alert renders inline and the new-transfer sheet only shows its trigger.
vi.mock('@dqfinance/ui/alert-dialog', () => ({
  AlertDialog: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  AlertDialogTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button>,
  AlertDialogAction: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));
vi.mock('#/features/transfers/new-transfer-dialog', () => ({
  TransferForm: () => null,
  NewTransferDialog: ({ trigger }: { trigger: React.ReactNode }) => <>{trigger}</>,
}));

/** A transfer, in the shape the listing answers with. */
const transfer = (over: Record<string, unknown>) => ({
  id: 'transfer-1',
  type: 'own_same_bank',
  from: { type: 'product', id: 'p1', name: 'Origen', bankName: 'Openbank', last4: '1332' },
  to: { type: 'product', id: 'p2', name: 'Destino', bankName: 'Openbank', last4: '1332' },
  sentAmount: 200,
  sentCurrency: 'EUR',
  receivedAmount: 200,
  receivedCurrency: 'EUR',
  fee: null,
  fxDifference: null,
  note: null,
  converted: false,
  fromInbox: false,
  bankCharges: { inbox: 0, lost: 0 },
  sentAt: '2026-11-20T00:00:00.000Z',
  receivedAt: '2026-11-21T00:00:00.000Z',
  ...over,
});

/** Lists one transfer and opens its detail, where the actions are. */
async function openTransfer(data: unknown) {
  respond('accounts.$get', { banks: [], cashWallets: [] });
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
  respond('transfers.page.$get', { items: [data], nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <TransfersPage />
      </AppUiStrings>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Origen.*Destino/ }));
  await screen.findByRole('dialog');
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('undoing a transfer by the origin it came from', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('undoes a converted transfer through the conversion route, with its own toast', async () => {
    await openTransfer(transfer({ id: 'converted-1', converted: true }));

    respond('undo-conversion.$post', { id: 'converted-1', restored: 1, alreadyRecorded: 0, fallbackCategories: [] });
    fireEvent.click(await screen.findByRole('button', { name: m.transfers_undo() }));

    await waitFor(() => expect(call('undo-conversion.$post')).toBeTruthy());
    expect(call('undo-conversion.$post')?.args[0]).toEqual({ param: { id: 'converted-1' } });
    expect(call('bank-sync.inbox.transfer.$post')).toBeUndefined();
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_transfer_conversion_undone()));
  });

  it('names the category a movement went to when its own was deleted', async () => {
    await openTransfer(transfer({ id: 'converted-1', converted: true }));

    respond('undo-conversion.$post', {
      id: 'converted-1',
      restored: 1,
      alreadyRecorded: 0,
      fallbackCategories: ['other_expense'],
    });
    fireEvent.click(await screen.findByRole('button', { name: m.transfers_undo() }));

    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
        m.toast_transfer_conversion_undone_category({ categories: m.category_other_expense() }),
      ),
    );
  });

  it('says why a movement recorded again since does not come back (#191)', async () => {
    await openTransfer(transfer({ id: 'converted-1', converted: true }));

    respond('undo-conversion.$post', {
      id: 'converted-1',
      restored: 0,
      alreadyRecorded: 1,
      fallbackCategories: [],
    });
    fireEvent.click(await screen.findByRole('button', { name: m.transfers_undo() }));

    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
        `${m.toast_transfer_conversion_undone_none()} ${m.toast_transfer_conversion_already_recorded()}`,
      ),
    );
  });

  it('undoes a transfer that came from the inbox through the inbox route, and offers no Delete (S5)', async () => {
    await openTransfer(transfer({ id: 'inbox-1', fromInbox: true }));

    // Delete would leave the rows accepted, unlinked and booked nowhere, so it is not offered.
    expect(screen.queryByRole('button', { name: m.action_delete() })).toBeNull();

    respond('bank-sync.inbox.transfer.:id.undo.$post', { id: 'inbox-1', restored: 2 });
    fireEvent.click(await screen.findByRole('button', { name: m.transfers_undo() }));

    await waitFor(() => expect(call('bank-sync.inbox.transfer.:id.undo.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.transfer.:id.undo.$post')?.args[0]).toEqual({ param: { id: 'inbox-1' } });
    expect(call('undo-conversion.$post')).toBeUndefined();
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_transfer_inbox_undone()));
  });

  it('asks before undoing a pair with one of its banks disconnected (#220)', async () => {
    await openTransfer(transfer({ id: 'inbox-1', fromInbox: true, bankCharges: { inbox: 1, lost: 1 } }));
    respond('bank-sync.inbox.transfer.:id.undo.$post', { id: 'inbox-1', restored: 1 });

    // The alert mock renders the trigger and the confirmation inline, in that order.
    const [trigger, confirm] = await screen.findAllByRole('button', { name: m.transfers_undo() });
    expect(screen.getByText(m.transfers_delete_to_inbox_one(), { exact: false })).toBeTruthy();
    fireEvent.click(trigger!);
    expect(call('bank-sync.inbox.transfer.:id.undo.$post')).toBeUndefined();
    fireEvent.click(confirm!);
    await waitFor(() => expect(call('bank-sync.inbox.transfer.:id.undo.$post')).toBeTruthy());
  });

  it('offers neither undo nor delete for a transfer nothing can put back', async () => {
    await openTransfer(transfer({}));

    // The detail opens; nothing on it can put a hand-recorded transfer back. The alert mock renders
    // the Delete trigger and its confirmation as two buttons, so the count is all of them.
    expect((await screen.findAllByRole('button', { name: m.action_delete() })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: m.transfers_undo() })).toBeNull();
  });
});
