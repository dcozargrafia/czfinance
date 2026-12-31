import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransferRow } from '#/features/transfers/transfer-row';
import type { Transfer } from '#/features/transfers/transfers-api';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/transfers/new-transfer-dialog', () => ({
  TransferForm: ({ close }: { close: () => void }) => <button onClick={close}>close form</button>,
}));

const TRANSFER: Transfer = {
  id: 'transfer',
  type: 'own_same_bank',
  from: { type: 'product', id: 'p1', name: 'Checking', bankName: 'Meridian', last4: '1332' },
  to: { type: 'product', id: 'p2', name: 'Savings', bankName: 'Meridian', last4: '2001' },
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
  recurringTransferId: null,
  reopensDueOn: null,
  sentAt: '2026-11-20T00:00:00.000Z',
  receivedAt: '2026-11-20T00:00:00.000Z',
};

function renderRow(over: Partial<Transfer> = {}, closed = false) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppUiStrings>
        <ul>
          <TransferRow transfer={{ ...TRANSFER, ...over }} closed={closed} />
        </ul>
      </AppUiStrings>
    </QueryClientProvider>,
  );
  return screen.getByRole('button', { name: /^Checking/ });
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('a transfer opened from its row (#254)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('names the two accounts, opens from the keyboard with no action focused, and gives the focus back', async () => {
    const user = userEvent.setup();
    const row = renderRow();
    expect(row.textContent).toMatch(new RegExp(`^Checking.*${m.label_to()}.*Savings`));
    row.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('says everything the row leaves out', async () => {
    fireEvent.click(
      renderRow({
        fee: 1.5,
        fxDifference: 3,
        note: 'January rent',
        receivedAmount: 230,
        receivedCurrency: 'USD',
        receivedAt: null,
      }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    for (const text of [
      'Meridian · Checking •••• 1332',
      'Meridian · Savings •••• 2001',
      m.transfer_type_own_same_bank(),
      m.label_in_transit(),
      m.label_fee(),
      formatMoney(1.5, 'EUR'),
      m.label_fx_difference(),
      formatMoney(3, 'EUR'),
      formatMoney(230, 'USD'),
      'January rent',
    ]) {
      expect(dialog.getByText(text)).toBeTruthy();
    }
  });

  it('with a closed side offers only Edit, and says why', async () => {
    fireEvent.click(renderRow({ converted: true }, true));
    await screen.findByRole('dialog');
    expect(button(m.action_edit())).toBeTruthy();
    expect(button(m.action_delete())).toBeNull();
    expect(button(m.transfers_undo())).toBeNull();
    expect(screen.getByText(m.transfers_closed_source())).toBeTruthy();
  });

  it('edits in the same sheet, and the focus goes back to the row', async () => {
    const row = renderRow();
    row.focus();
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole('button', { name: m.action_edit() }));
    expect(screen.getByRole('dialog', { name: m.transfers_edit() })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'close form' }));
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('marks it received from the row, without opening it or losing the focus', async () => {
    const row = renderRow({ receivedAt: null });
    const mark = button(m.transfers_mark_received())!;
    expect(row.contains(mark)).toBe(false);
    fireEvent.click(mark);
    expect(document.activeElement).toBe(row);
    await waitFor(() => expect(calls.some(({ path }) => path.endsWith('received.$post'))).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the sheet open with the reason when an undo fails', async () => {
    fail('undo-conversion.$post', 500, 'internal', 'Broken');
    fireEvent.click(renderRow({ converted: true }));
    fireEvent.click(await screen.findByRole('button', { name: m.transfers_undo() }));
    expect((await screen.findByRole('alert')).textContent).toBe('Broken');
  });
});
