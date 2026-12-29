import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PendingRecurringExpenses } from '#/features/recurring-expenses/pending-recurring-expenses';
import { PendingRecurringTransfers } from '#/features/recurring-transfers/pending-recurring-transfers';
import { useRecurringTransfers } from '#/features/recurring-transfers/recurring-transfers-api';
import { RecurringTransfersList } from '#/features/recurring-transfers/recurring-transfers-list';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const DUE = '2026-11-10';

const EXPENSE = {
  id: 'bill',
  name: 'Netflix',
  amount: 12.99,
  currency: 'EUR',
  source: { type: 'product' as const, id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  category: { id: 'subs', name: 'Suscripciones' },
  frequency: 'monthly' as const,
  startsOn: DUE,
  nextDueOn: DUE,
  active: true,
  undoableSkip: null,
};

const TRANSFER = {
  id: 'savings',
  name: 'Ahorro',
  amount: 150,
  currency: 'EUR',
  from: { type: 'product' as const, id: 'p1', name: 'Corriente' },
  to: { type: 'product' as const, id: 'p2', name: 'Ahorro' },
  frequency: 'monthly' as const,
  startsOn: DUE,
  nextDueOn: DUE,
  active: true,
  undoableSkip: null as string | null,
};

function show(content: React.ReactNode) {
  respond('accounts.$get', { banks: [], cashWallets: [] });
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AppUiStrings>{content}</AppUiStrings>
    </QueryClientProvider>,
  );
}

/** Presses the button of the toast that said `message`, once the row that opened it is gone. */
async function undoFromToast(message: string, unmount: () => void) {
  const shown = () => vi.mocked(toast.success).mock.calls.find(([text]) => text === message);
  await waitFor(() => expect(shown()).toBeTruthy());
  unmount();
  (shown()![1] as unknown as { action: { onClick: () => void } }).action.onClick();
}

const sent = (path: string) => calls.find((entry) => entry.path.endsWith(path))?.args[0];

describe('undoing a confirm or a skip (#173)', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('takes a skipped bill back from the toast', async () => {
    respond('recurring-expenses.:id.skip.$post', { nextDueOn: '2026-12-10', skippedOn: DUE });
    respond('recurring-expenses.:id.undo-skip.$post', { nextDueOn: DUE });
    const { unmount } = show(<PendingRecurringExpenses items={[EXPENSE]} />);
    fireEvent.click(screen.getByRole('button', { name: m.action_skip() }));
    await undoFromToast(m.toast_recurring_skipped({ date: formatDay(DUE) }), unmount);
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_undone()));
    expect(sent('undo-skip.$post')).toEqual({ param: { id: 'bill' }, json: { dueOn: DUE } });
  });

  it('deletes the expense of a bill confirmed by mistake', async () => {
    respond('recurring-expenses.:id.confirm.$post', { transaction: { id: 'tx' }, nextDueOn: '2026-12-10' });
    respond('transactions.:id.$delete', { id: 'tx', deleted: true, reopenedOn: DUE, backInInbox: false });
    const { unmount } = show(<PendingRecurringExpenses items={[EXPENSE]} />);
    fireEvent.submit(screen.getByRole('button', { name: m.action_confirm() }).closest('form')!);
    await undoFromToast(m.toast_recurring_confirmed(), unmount);
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_undone()));
    expect(sent('transactions.:id.$delete')).toEqual({ param: { id: 'tx' } });
  });

  it('deletes the transfer confirmed by mistake', async () => {
    respond('recurring-transfers.:id.confirm.$post', { transferId: 'tr', nextDueOn: '2026-12-10' });
    respond('transfers.:id.$delete', { id: 'tr', deleted: true, reopenedOn: DUE });
    const { unmount } = show(<PendingRecurringTransfers items={[TRANSFER]} />);
    fireEvent.submit(screen.getByRole('button', { name: m.action_confirm() }).closest('form')!);
    await undoFromToast(m.toast_recurring_transfer_confirmed(), unmount);
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_undone()));
    expect(sent('transfers.:id.$delete')).toEqual({ param: { id: 'tr' } });
  });

  it('says why when the skip can no longer be undone', async () => {
    respond('recurring-transfers.:id.skip.$post', { nextDueOn: '2026-12-10', skippedOn: DUE });
    const reason = m.error_recurring_skip_not_undoable();
    fail('recurring-transfers.:id.undo-skip.$post', 409, 'recurring_skip_not_undoable', reason);
    const { unmount } = show(<PendingRecurringTransfers items={[TRANSFER]} />);
    fireEvent.click(screen.getByRole('button', { name: m.action_skip() }));
    await undoFromToast(m.toast_recurring_skipped({ date: formatDay(DUE) }), unmount);
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith(reason));
  });

  it('keeps the way back on the row of the last skip, and only there', async () => {
    respond('recurring-transfers.:id.undo-skip.$post', { nextDueOn: DUE });
    const skipped = { ...TRANSFER, nextDueOn: '2026-12-10', undoableSkip: DUE };
    respond('recurring-transfers.$get', [skipped, { ...TRANSFER, id: 'other', name: 'Otra' }]);
    const Schedule = () => <RecurringTransfersList transfers={useRecurringTransfers()} />;
    show(<Schedule />);
    await screen.findByText('Otra');
    expect(screen.queryByRole('button', { name: m.recurring_undo_skip({ name: 'Otra' }) })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: m.recurring_undo_skip({ name: 'Ahorro' }) }));
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_undone()));
    expect(sent('undo-skip.$post')).toEqual({ param: { id: 'savings' }, json: { dueOn: DUE } });
  });
});
