import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { m } from '#/shared/i18n';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix selects need a browser; a native select carries the choice the same way, so the flow under
// test (what is picked, marked, created and sent) is what these tests read.
vi.mock('#/features/counterparties/counterparty-select', () => ({
  CounterpartySelect: ({
    id,
    label,
    contacts,
    value,
    onChange,
    emptyLabel,
  }: {
    id: string;
    label: string;
    contacts: { id: string; name: string }[];
    value: string;
    onChange: (counterpartyId: string) => void;
    emptyLabel?: string;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{emptyLabel ?? m.contact_pick_none()}</option>
        {contacts.map((contact) => (
          <option key={contact.id} value={contact.id}>
            {contact.name}
          </option>
        ))}
      </select>
    </label>
  ),
}));

const CONTACTS = [
  { id: 'mercadona', name: 'Mercadona', kind: 'business' },
  { id: 'bar-pepe', name: 'Bar Pepe', kind: 'business' },
];

const row = (over: Record<string, unknown>) => ({
  type: 'expense',
  amountCents: 4550,
  currency: 'EUR',
  bookedOn: '2026-11-20',
  title: 'Compra',
  description: null,
  duplicate: false,
  possibleDuplicate: false,
  pairRowId: null,
  absorbedInto: null,
  suggestedCategoryId: null,
  suggestedCounterpartyId: null,
  ...over,
});

const ROWS = {
  pending: 5,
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
        row({ id: 'row-exp', title: 'Mercadona', description: 'Mercadona S.A.', suggestedCounterpartyId: 'mercadona' }),
        row({ id: 'row-other', title: 'Farmacia' }),
        row({ id: 'row-same', title: 'Compra', description: 'mercadona' }),
        row({ id: 'row-dup', title: 'Ya registrado', duplicate: true, suggestedCounterpartyId: 'mercadona' }),
        row({ id: 'row-leg', title: 'Transferencia', pairRowId: 'row-leg-other' }),
        row({ id: 'row-inc', type: 'income', amountCents: 120000, title: 'Nomina' }),
      ],
    },
  ],
};

function renderPage() {
  respond('bank-sync.inbox.$get', ROWS);
  respond('categories.$get', []);
  respond('counterparties.$get', CONTACTS);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <InboxPage />
    </QueryClientProvider>,
  );
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));
const contactSelect = (title: string) => screen.getByLabelText(m.contact_row({ title })) as HTMLSelectElement;

describe('contacts in the review inbox', () => {
  beforeEach(() => {
    resetApi();
    // The list the API answers: a creation adds to it, as the refetch after it would.
    CONTACTS.length = 2;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('preselects and marks the learned contact, reuses a contact named alike, and hides duplicates and transfer legs', async () => {
    renderPage();

    const mercadona = (await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }))) as HTMLSelectElement;
    await waitFor(() => expect(mercadona.options.length).toBeGreaterThan(1));
    expect(mercadona.value).toBe('mercadona');
    expect(within(mercadona.closest('li')!).getByText(m.contact_suggested())).toBeTruthy();

    // Nothing learned, but a contact already goes by that name: it is picked, unmarked, and not offered to create.
    const alike = contactSelect('Compra');
    expect(alike.value).toBe('mercadona');
    expect(within(alike.closest('li')!).queryByText(m.contact_suggested())).toBeNull();
    expect(screen.queryByRole('button', { name: m.contact_create({ name: 'mercadona' }) })).toBeNull();

    // A new counterparty stays empty and offers to create the contact from its name.
    expect(contactSelect('Farmacia').value).toBe('');
    expect(screen.getByRole('button', { name: m.contact_create({ name: 'Farmacia' }) })).toBeTruthy();

    // Duplicates and transfer legs carry no contact selector at all.
    expect(screen.queryByLabelText(m.contact_row({ title: 'Ya registrado' }))).toBeNull();
    expect(screen.queryByLabelText(m.contact_row({ title: 'Transferencia' }))).toBeNull();
  });

  it('creates the contact a row names as a business, assigns it, and sends it on accept', async () => {
    const created = { id: 'new-farmacia', name: 'Farmacia', kind: 'business' };
    respond('counterparties.$post', created);
    respond('bank-sync.inbox.accept.$post', { accepted: 2, skipped: [] });
    renderPage();

    await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }));
    fireEvent.click(screen.getByRole('button', { name: m.contact_create({ name: 'Farmacia' }) }));
    // The refetch after creating answers with the contact it made.
    CONTACTS.push(created);

    await waitFor(() => expect(call('counterparties.$post')).toBeTruthy());
    expect(call('counterparties.$post')?.args[0]).toEqual({ json: { name: 'Farmacia', kind: 'business' } });
    await waitFor(() => expect(contactSelect('Farmacia').value).toBe('new-farmacia'));
    expect(screen.queryByRole('button', { name: m.contact_create({ name: 'Farmacia' }) })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Mercadona' }) }));
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Farmacia' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 2 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: {
        rowIds: ['row-exp', 'row-other'],
        counterpartyIds: { 'row-exp': 'mercadona', 'row-other': 'new-farmacia' },
      },
    });
  });

  it('assigns one contact to the ticked rows in bulk, replacing their suggestions', async () => {
    respond('bank-sync.inbox.accept.$post', { accepted: 2, skipped: [] });
    renderPage();

    await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }));
    for (const title of ['Mercadona', 'Farmacia'])
      fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title }) }));

    fireEvent.change(screen.getByLabelText(m.contact_bulk()), { target: { value: 'bar-pepe' } });

    const mercadona = contactSelect('Mercadona');
    expect(mercadona.value).toBe('bar-pepe');
    expect(contactSelect('Farmacia').value).toBe('bar-pepe');
    expect(within(mercadona.closest('li')!).queryByText(m.contact_suggested())).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 2 }) }));
    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: { rowIds: ['row-exp', 'row-other'], counterpartyIds: { 'row-exp': 'bar-pepe', 'row-other': 'bar-pepe' } },
    });
  });

  it('lets an explicit "No contact" win over the suggestion, unmarked and left out of accept', async () => {
    respond('bank-sync.inbox.accept.$post', { accepted: 1, skipped: [] });
    renderPage();

    const mercadona = (await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }))) as HTMLSelectElement;
    await waitFor(() => expect(mercadona.options.length).toBeGreaterThan(1));
    fireEvent.change(mercadona, { target: { value: '' } });
    expect(mercadona.value).toBe('');
    expect(within(mercadona.closest('li')!).queryByText(m.contact_suggested())).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Mercadona' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));
    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({ json: { rowIds: ['row-exp'] } });
  });

  it('shows the API message when a chosen contact is refused', async () => {
    fail('bank-sync.inbox.accept.$post', 404, 'counterparty_not_found', m.error_counterparty_not_found());
    renderPage();

    await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }));
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Mercadona' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(m.error_counterparty_not_found());
  });
});
