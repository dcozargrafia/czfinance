import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix dialogs and the source picker need a browser; the sheet renders inline and a native select
// carries the choice the same way, so the flow under test is what these tests read.
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({
    title,
    trigger,
    children,
  }: {
    title: string;
    trigger: ReactNode;
    children: (close: () => void) => ReactNode;
  }) => (
    <>
      {trigger}
      <section>
        <h2>{title}</h2>
        {children(() => {})}
      </section>
    </>
  ),
}));
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({
    id,
    label,
    options,
    value,
    onChange,
  }: {
    id: string;
    label: string;
    options: { key: string; label: string; currency: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="" />
        {options.map((option) => (
          <option key={option.key} value={option.key}>{`${option.label} · ${option.currency}`}</option>
        ))}
      </select>
    </label>
  ),
}));

/** One bank with two products: the movement left the first, and the other side is the second. */
const TREE = {
  banks: [
    {
      id: 'b1',
      name: 'Openbank',
      accounts: [
        {
          id: 'a1',
          name: 'Cuenta',
          last4: '1332',
          products: [
            {
              id: 'p1',
              type: 'checking',
              name: 'Origen',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [],
              pockets: [],
            },
            {
              id: 'p2',
              type: 'savings',
              name: 'Destino',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [],
              pockets: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

const BALANCES = { accounts: [], creditCards: [], inTransit: [], netWorth: [] };

/** A staged movement, in the shape the inbox answers with. */
const row = (over: Record<string, unknown>) => ({
  type: 'expense',
  amountCents: 4550,
  currency: 'EUR',
  bookedOn: '2026-11-20',
  title: 'Compra',
  description: null,
  duplicate: false,
  possibleDuplicate: false,
  bills: [],
  transfers: [],
  pairRowId: null,
  ...over,
});

/** One loose expense on Openbank and one loose income on CaixaBank, both mapped. */
const TWO_ROWS = {
  pending: 2,
  pairs: [],
  groups: [
    {
      linkId: 'link-openbank',
      bank: 'Openbank',
      displayName: null,
      ibanLast4: '1332',
      // The product the row sits on: the picker must never offer it as the other side.
      productId: 'p1',
      currency: 'EUR',
      rows: [row({ id: 'row-out', title: 'Transferencia emitida' })],
    },
    {
      linkId: 'link-caixabank',
      bank: 'CaixaBank',
      displayName: null,
      ibanLast4: '5766',
      productId: 'product-caixabank',
      currency: 'EUR',
      rows: [row({ id: 'row-in', type: 'income', title: 'Transferencia recibida' })],
    },
  ],
};

/** One loose expense on Openbank, nobody mapped it to a transfer yet, and no suggestion covers it. */
const ONE_ROW = {
  pending: 1,
  pairs: [],
  groups: [TWO_ROWS.groups[0]],
};

function renderPage(inbox: unknown = ONE_ROW) {
  respond('bank-sync.inbox.$get', inbox);
  respond('accounts.$get', TREE);
  respond('balances.$get', BALANCES);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <InboxPage />
    </QueryClientProvider>,
  );
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('converting waiting movements into transfers', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('converts one waiting movement with the other side picked in the sheet (S1a)', async () => {
    respond('bank-sync.inbox.accept-transfer.$post', { transferId: 'transfer-1' });
    renderPage();

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia emitida' }) }),
    );

    // The movement left this account, so the sheet asks where the money arrived.
    const picker = await screen.findByLabelText(m.transactions_convert_to());
    await screen.findByRole('option', { name: 'Destino · EUR' });
    // The row sits on Origen, so the other side can never be that same account.
    expect(screen.queryByRole('option', { name: 'Origen · EUR' })).toBeNull();
    // The row is deleted and the transfer keeps no category: say so before submitting.
    expect(screen.getByText(m.transactions_convert_warning())).toBeTruthy();
    fireEvent.change(picker, { target: { value: 'product:p2' } });
    // happy-dom does not always synthesize submit from a click, so submit the form directly.
    fireEvent.submit(picker.closest('form')!);

    await waitFor(() => expect(call('bank-sync.inbox.accept-transfer.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept-transfer.$post')?.args[0]).toEqual({
      json: { rowId: 'row-out', otherSide: { type: 'product', id: 'p2' } },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_transfer_converted()));
  });

  it('keeps the conversion off for a movement the user already recorded (D3, S8)', async () => {
    // The inbox keeps a recorded movement out of "select all"; converting it would count it twice.
    renderPage({
      pending: 1,
      pairs: [],
      groups: [
        { ...TWO_ROWS.groups[0]!, rows: [row({ id: 'row-out', title: 'Transferencia emitida', duplicate: true })] },
      ],
    });

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia emitida' }) }),
    );

    const convert = screen.getByRole('button', { name: m.inbox_convert() }) as HTMLButtonElement;
    expect(convert.disabled).toBe(true);
    expect(document.getElementById(convert.getAttribute('aria-describedby')!)?.textContent).toBe(
      m.inbox_convert_duplicate(),
    );
    // The sheet never opens, so there is no picker to book the double movement with.
    expect(screen.queryByLabelText(m.transactions_convert_to())).toBeNull();
  });
});

describe('pairing two waiting movements by hand', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('pairs two rows the suggestion missed and sends the manual flag (S1b)', async () => {
    respond('bank-sync.inbox.accept-pair.$post', { transferId: 'transfer-2' });
    renderPage(TWO_ROWS);

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia emitida' }) }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia recibida' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_pair_manual() }));

    await waitFor(() => expect(call('bank-sync.inbox.accept-pair.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept-pair.$post')?.args[0]).toEqual({
      json: { expenseRowId: 'row-out', incomeRowId: 'row-in', manual: true },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_pair()));
  });

  it('keeps the pair off, with the failing rule in words under it, until the two rows match (S4)', async () => {
    const differentAmounts = {
      ...TWO_ROWS,
      groups: [
        TWO_ROWS.groups[0]!,
        {
          ...TWO_ROWS.groups[1]!,
          rows: [row({ id: 'row-in', type: 'income', title: 'Transferencia recibida', amountCents: 4600 })],
        },
      ],
    };
    renderPage(differentAmounts);

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia emitida' }) }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Transferencia recibida' }) }));

    const pair = screen.getByRole('button', { name: m.inbox_pair_manual() }) as HTMLButtonElement;
    expect(pair.disabled).toBe(true);
    expect(document.getElementById(pair.getAttribute('aria-describedby')!)?.textContent).toBe(
      m.transactions_merge_amount(),
    );
  });
});
