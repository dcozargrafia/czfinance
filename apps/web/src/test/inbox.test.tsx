import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { m } from '#/shared/i18n';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

/** A staged movement, in the shape the inbox answers with. */
const row = (over: Record<string, unknown>) => ({
  type: 'expense',
  amountCents: 4550,
  currency: 'EUR',
  bookedOn: '2026-11-20',
  title: 'Compra',
  statementFullText: null,
  description: null,
  duplicate: false,
  possibleDuplicate: false,
  bills: [],
  transfers: [],
  pairRowId: null,
  absorbedInto: null,
  suggestedCategoryId: null,
  suggestedTitle: null,
  ...over,
});

/** Two accounts waiting, one of them with a movement the user already has. */
const ROWS = {
  pending: 3,
  pairs: [],
  groups: [
    {
      linkId: 'link-openbank',
      bank: 'Openbank',
      displayName: null,
      ibanLast4: '1332',
      productId: 'product-openbank',
      currency: 'EUR',
      rows: [row({ id: 'row-a' }), row({ id: 'row-dup', title: 'Ya registrado', duplicate: true })],
    },
    {
      linkId: 'link-caixabank',
      bank: 'CaixaBank',
      displayName: null,
      ibanLast4: '5766',
      productId: 'product-caixabank',
      currency: 'EUR',
      rows: [row({ id: 'row-c', type: 'income', amountCents: 120000, title: 'Nómina' })],
    },
  ],
};

/** Two halves of one transfer between the accounts, waiting for the user to accept or split. */
const PAIR_ROW = row({ id: 'row-out', amountCents: 20000, title: 'Transferencia emitida', pairRowId: 'row-in' });
const INCOME_ROW = row({
  id: 'row-in',
  type: 'income',
  amountCents: 20000,
  bookedOn: '2026-11-21',
  title: 'Transferencia recibida',
  pairRowId: 'row-out',
});
const PAIRED = {
  pending: 2,
  groups: [
    {
      linkId: 'link-openbank',
      bank: 'Openbank',
      displayName: null,
      ibanLast4: '1332',
      productId: 'product-openbank',
      currency: 'EUR',
      rows: [PAIR_ROW],
    },
    {
      linkId: 'link-caixabank',
      bank: 'CaixaBank',
      displayName: null,
      ibanLast4: '5766',
      productId: 'product-caixabank',
      currency: 'EUR',
      rows: [INCOME_ROW],
    },
  ],
  pairs: [
    {
      expenseRowId: 'row-out',
      incomeRowId: 'row-in',
      amountCents: 20000,
      currency: 'EUR',
      from: { bank: 'Openbank', ibanLast4: '1332' },
      to: { bank: 'CaixaBank', ibanLast4: '5766' },
    },
  ],
};

/** The leg that arrives in a later sync: its other half is already in a transfer the user recorded (S3). */
const LATE_LEG = {
  pending: 1,
  pairs: [],
  groups: [
    {
      linkId: 'link-caixabank',
      bank: 'CaixaBank',
      displayName: null,
      ibanLast4: '5766',
      productId: 'product-caixabank',
      currency: 'EUR',
      rows: [
        row({
          id: 'row-late',
          type: 'income',
          amountCents: 20000,
          bookedOn: '2026-11-21',
          title: 'Transferencia recibida',
          absorbedInto: { transferId: 'transfer-1', bank: 'Openbank' },
        }),
      ],
    },
  ],
};

function renderPage(inbox: unknown = ROWS) {
  respond('bank-sync.inbox.$get', inbox);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <InboxPage />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
  return client;
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('review inbox', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists the movements of each account, and the one already recorded stays marked (S5, S12)', async () => {
    renderPage();

    expect(await screen.findByText('Openbank •••• 1332')).toBeTruthy();
    expect(screen.getByText('CaixaBank •••• 5766')).toBeTruthy();
    expect(screen.getByText(m.import_duplicate())).toBeTruthy();
    expect(screen.getByText(m.inbox_count({ count: 3 }))).toBeTruthy();
  });

  it('selects a whole account but never the movements already recorded', async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_all({ account: 'Openbank •••• 1332' }) }),
    );

    // The duplicate stays out, so accepting cannot double it.
    expect(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) })).toBeTruthy();
    respond('bank-sync.inbox.accept.$post', { accepted: 1, settledIncomes: [], skipped: [] });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({ json: { rowIds: ['row-a'] } });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_accepted({ count: 1 })));
  });

  it('proposes the learned title, lets the user change any, and books each row with its title (#131)', async () => {
    renderPage({
      pending: 2,
      pairs: [],
      groups: [
        {
          linkId: 'link-openbank',
          bank: 'Openbank',
          displayName: null,
          ibanLast4: '1332',
          productId: 'product-openbank',
          currency: 'EUR',
          rows: [
            row({ id: 'row-a', title: 'PAGO MOVIL EN MERCADONA 802518', suggestedTitle: 'Mercadona' }),
            row({ id: 'row-b', title: 'RECIBO LUZ', amountCents: 6000 }),
          ],
        },
      ],
    });

    const learned = (await screen.findByLabelText(
      m.title_row({ title: 'PAGO MOVIL EN MERCADONA 802518' }),
    )) as HTMLInputElement;
    expect(learned.value).toBe('Mercadona');
    expect(screen.getByText(m.title_suggested())).toBeTruthy();
    // What the bank said stays in sight once the title differs from it.
    expect(screen.getByText(m.title_statement({ text: 'PAGO MOVIL EN MERCADONA 802518' }))).toBeTruthy();
    const plain = screen.getByLabelText(m.title_row({ title: 'RECIBO LUZ' })) as HTMLInputElement;
    expect(plain.value).toBe('RECIBO LUZ');

    fireEvent.change(plain, { target: { value: 'Iberdrola' } });
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_all({ account: 'Openbank •••• 1332' }) }));
    respond('bank-sync.inbox.accept.$post', { accepted: 2, settledIncomes: [], skipped: [] });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 2 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: { rowIds: ['row-a', 'row-b'], titles: { 'row-a': 'Mercadona', 'row-b': 'Iberdrola' } },
    });
  });

  it('puts the bank text back when the title is left empty (#131)', async () => {
    renderPage();

    const field = (await screen.findByLabelText(m.title_row({ title: 'Compra' }))) as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.blur(field);
    expect(field.value).toBe('Compra');
  });

  it('says why a movement it sent booked nothing', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Ya registrado' }) }));
    respond('bank-sync.inbox.accept.$post', {
      accepted: 0,
      settledIncomes: [],
      skipped: [{ id: 'row-dup', reason: 'duplicate' }],
    });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));

    expect(await screen.findByText(new RegExp(`Ya registrado .* ${m.inbox_skip_duplicate()}`))).toBeTruthy();
    expect(vi.mocked(toast.success)).not.toHaveBeenCalled();
  });

  it('dismisses the movements of one account', async () => {
    renderPage();

    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_all({ account: 'CaixaBank •••• 5766' }) }),
    );
    respond('bank-sync.inbox.dismiss.$post', { dismissed: 1 });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_dismiss({ count: 1 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.dismiss.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.dismiss.$post')?.args[0]).toEqual({ json: { rowIds: ['row-c'] } });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_dismissed({ count: 1 })));
  });

  it('suggests the transfer as one card, books it as one transfer, or splits it (S6)', async () => {
    const client = renderPage(PAIRED);

    expect(await screen.findByText(/Openbank .* CaixaBank/)).toBeTruthy();
    // A paired movement is not offered row by row until the user splits it.
    expect(screen.queryByText('Transferencia emitida')).toBeNull();

    respond('bank-sync.inbox.accept-pair.$post', { transferId: 'transfer-1' });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_pair_accept() }));

    await waitFor(() => expect(call('bank-sync.inbox.accept-pair.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept-pair.$post')?.args[0]).toEqual({
      json: { expenseRowId: 'row-out', incomeRowId: 'row-in' },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_pair()));

    // Split: the suggestion goes away and both halves are back in their accounts.
    await client.refetchQueries();
    fireEvent.click(await screen.findByRole('button', { name: m.inbox_pair_split() }));
    expect(await screen.findByText('Transferencia recibida')).toBeTruthy();
    expect(screen.getByText('Transferencia emitida')).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.inbox_pair_split() })).toBeNull();
  });

  it('shows the actions only with a row ticked, and says how many (#174)', async () => {
    renderPage();
    const box = await screen.findByRole('checkbox', { name: m.inbox_select_row({ title: 'Compra' }) });
    expect(screen.queryByRole('group', { name: m.selection_label() })).toBeNull();
    fireEvent.click(box);

    const bar = screen.getByRole('group', { name: m.selection_label() });
    expect(bar.textContent).toContain(m.selection_count({ count: 1 }));
    expect(bar.contains(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }))).toBe(true);
    expect(bar.contains(screen.getByRole('button', { name: m.inbox_dismiss({ count: 1 }) }))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: m.selection_clear() }));
    expect(screen.queryByRole('group', { name: m.selection_label() })).toBeNull();
  });

  it('explains an account with no product instead of reusing the skip reason (D-C)', async () => {
    renderPage({
      pending: 1,
      pairs: [],
      groups: [
        {
          linkId: 'link-unmapped',
          bank: 'Openbank',
          displayName: null,
          ibanLast4: '1332',
          productId: null,
          currency: 'EUR',
          rows: [row({ id: 'row-unmapped' })],
        },
      ],
    });

    expect(await screen.findByText(m.inbox_unmapped_note())).toBeTruthy();
    // The terse reason stays in the list of movements left alone, never as the group's note.
    expect(screen.queryByText(m.inbox_skip_unmapped())).toBeNull();
  });

  it('says everything was reviewed to someone with a bank', async () => {
    respond('connections.$get', [{ id: 'connection-1', status: 'expired', links: [] }]);
    renderPage({ pending: 0, groups: [], pairs: [] });

    expect(await screen.findByText(m.inbox_empty())).toBeTruthy();
    expect(await screen.findByText(m.inbox_empty_hint())).toBeTruthy();
    expect(screen.queryByRole('link', { name: m.bank_connections_connect() })).toBeNull();
  });

  it.each([
    ['never started one', []],
    ['never finished one', [{ id: 'connection-1', status: 'failed', links: [] }]],
  ])('says what the inbox is for to someone who %s (#182)', async (_case, connections) => {
    respond('connections.$get', connections);
    renderPage({ pending: 0, groups: [], pairs: [] });

    expect(await screen.findByText(m.inbox_empty_no_bank_hint())).toBeTruthy();
    expect(screen.queryByText(m.inbox_empty_hint())).toBeNull();
    const link = screen.getByRole('link', { name: m.bank_connections_connect() });
    expect(link.getAttribute('href')).toBe('/accounts');
  });

  it('counts one movement in the singular in the toasts (D-B)', () => {
    expect(m.toast_inbox_accepted({ count: 1 }, { locale: 'es' })).toBe('Registrado 1.');
    expect(m.toast_inbox_accepted({ count: 4 }, { locale: 'es' })).toBe('Registrados 4.');
    expect(m.toast_inbox_dismissed({ count: 1 }, { locale: 'es' })).toBe('Descartado 1.');
    expect(m.toast_inbox_dismissed({ count: 2 }, { locale: 'es' })).toBe('Descartados 2.');
    // English reads the same for either count.
    expect(m.toast_inbox_accepted({ count: 1 })).toBe('Recorded 1.');
    expect(m.toast_inbox_accepted({ count: 3 })).toBe('Recorded 3.');
    expect(m.toast_inbox_dismissed({ count: 1 })).toBe('Left out 1.');
  });

  it('shows the API’s message when the inbox cannot be read', async () => {
    fail('bank-sync.inbox.$get', 500, 'internal', 'Something went wrong on our side.');

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InboxPage />
      </QueryClientProvider>,
      { wrapper: AppUiStrings },
    );

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong on our side.');
  });

  it('offers the leg that arrives later as the other half of the transfer already booked (S3)', async () => {
    renderPage(LATE_LEG);

    // The card names both accounts the way a suggested pair does, on the section of its own.
    expect(await screen.findByText(/Openbank .* CaixaBank/)).toBeTruthy();
    expect(screen.getByText(m.inbox_absorbed())).toBeTruthy();
    expect(screen.getByText(m.inbox_absorbed_hint())).toBeTruthy();
    // The row is not offered on its own while the card holds it.
    expect(screen.queryByText('Transferencia recibida')).toBeNull();

    respond('bank-sync.inbox.accept-into-transfer.$post', { transferId: 'transfer-1' });
    fireEvent.click(screen.getByRole('button', { name: m.inbox_pair_accept() }));

    await waitFor(() => expect(call('bank-sync.inbox.accept-into-transfer.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept-into-transfer.$post')?.args[0]).toEqual({
      json: { rowId: 'row-late', transferId: 'transfer-1' },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_pair()));
  });

  it('puts the late leg back on its account when it is not that transfer (S3)', async () => {
    renderPage(LATE_LEG);

    expect(await screen.findByText(/Openbank .* CaixaBank/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: m.inbox_pair_split() }));

    // Back among the movements of its account, where it can be booked or dismissed on its own.
    expect(await screen.findByText('Transferencia recibida')).toBeTruthy();
    expect(call('bank-sync.inbox.accept-into-transfer.$post')).toBeUndefined();
  });

  it('shows the end of a bank text longer than a title under its field (#271)', async () => {
    const title = 'x'.repeat(120);
    const [group] = ROWS.groups;
    const rows = [row({ id: 'row-long', title, statementFullText: `${title} the end` })];
    renderPage({ pending: 1, pairs: [], groups: [{ ...group, rows }] });
    expect(await screen.findByText(m.title_statement({ text: '… the end' }))).toBeTruthy();
  });
});
