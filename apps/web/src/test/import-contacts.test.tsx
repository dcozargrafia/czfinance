import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportPage } from '#/features/transactions/import-page';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('#/features/accounts/sources', () => ({
  useSources: () => ({
    sources: [
      {
        key: 'product:p1',
        ref: { type: 'product', id: 'p1' },
        label: 'Hucha',
        group: 'Bank',
        currency: 'EUR',
        cardKind: null,
        balance: null,
        debt: null,
      },
    ],
  }),
}));
// Radix selects need a browser; native selects carry the choice the same way, so the flow under
// test (what is picked, marked, created and sent) is what these tests read.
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
    options: { key: string; label: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{m.label_none()}</option>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));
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

const PREVIEW = {
  created: 0,
  skipped: 0,
  rows: [
    {
      type: 'expense',
      amount: 12.5,
      occurredAt: '2026-11-20',
      title: 'Mercadona',
      description: null,
      categoryId: 'other-expense',
      categoryName: 'Other expenses',
      counterpartyId: null,
      suggestedCounterpartyId: 'mercadona',
      duplicate: false,
      possibleDuplicate: false,
    },
    {
      type: 'expense',
      amount: 8,
      occurredAt: '2026-11-21',
      title: 'Farmacia',
      description: null,
      categoryId: 'other-expense',
      categoryName: 'Other expenses',
      counterpartyId: null,
      suggestedCounterpartyId: null,
      duplicate: false,
      possibleDuplicate: false,
    },
  ],
};

const dryRunOf = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;

function renderPage() {
  respond('transactions.import.$post', PREVIEW, dryRunOf);
  respond('transactions.import.$post', { created: 2, skipped: 0, rows: PREVIEW.rows }, (args) => !dryRunOf(args));
  respond('counterparties.$get', CONTACTS);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ImportPage />
    </QueryClientProvider>,
  );
}

const contactSelect = (title: string) => screen.getByLabelText(m.contact_row({ title })) as HTMLSelectElement;

/** What the import posted once the dry run: the rows with the contacts the preview picked. */
const submittedRows = () =>
  calls
    .filter((entry) => entry.path.endsWith('transactions.import.$post'))
    .map((entry) => (entry.args[0] as { json: { dryRun: boolean; rows: { counterpartyId?: string }[] } }).json)
    .find((json) => !json.dryRun)?.rows;

async function loadStatement() {
  fireEvent.change(screen.getByLabelText(m.label_source()), { target: { value: 'product:p1' } });
  fireEvent.change(screen.getByLabelText(m.import_paste()), {
    target: { value: 'fecha,concepto,importe\n2026-11-20,Mercadona,-12.50\n2026-11-21,Farmacia,-8.00' },
  });
  await screen.findByLabelText(m.contact_row({ title: 'Mercadona' }));
}

describe('contacts in the import preview', () => {
  beforeEach(() => {
    resetApi();
    // The list the API answers: a creation adds to it, as the refetch after it would.
    CONTACTS.length = 2;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('preselects and marks the learned contact, and offers to create the missing one', async () => {
    renderPage();
    await loadStatement();

    const mercadona = contactSelect('Mercadona');
    await waitFor(() => expect(mercadona.options.length).toBeGreaterThan(1));
    expect(mercadona.value).toBe('mercadona');
    expect(within(mercadona.closest('td')!).getByText(m.contact_suggested())).toBeTruthy();

    expect(contactSelect('Farmacia').value).toBe('');
    expect(screen.getByRole('button', { name: m.contact_create({ name: 'Farmacia' }) })).toBeTruthy();
  });

  it('creates the missing contact as a business and imports each row with the contact it picked', async () => {
    const created = { id: 'new-farmacia', name: 'Farmacia', kind: 'business' };
    respond('counterparties.$post', created);
    renderPage();
    await loadStatement();

    fireEvent.click(screen.getByRole('button', { name: m.contact_create({ name: 'Farmacia' }) }));
    // The refetch after creating answers with the contact it made.
    CONTACTS.push(created);
    await waitFor(() => expect(calls.find((entry) => entry.path.endsWith('counterparties.$post'))).toBeTruthy());
    expect(calls.find((entry) => entry.path.endsWith('counterparties.$post'))?.args[0]).toEqual({
      json: { name: 'Farmacia', kind: 'business' },
    });
    await waitFor(() => expect(contactSelect('Farmacia').value).toBe('new-farmacia'));

    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 2 }) }));
    await waitFor(() => expect(submittedRows()).toBeTruthy());
    expect(submittedRows()?.map((row) => row.counterpartyId)).toEqual(['mercadona', 'new-farmacia']);
  });

  it('drops the picks of a statement once another one is pasted', async () => {
    renderPage();
    await loadStatement();

    fireEvent.change(screen.getByLabelText(m.contact_bulk()), { target: { value: 'bar-pepe' } });
    expect(contactSelect('Mercadona').value).toBe('bar-pepe');

    // A new statement is a new preview: the pick of the old rows never lands on a row that took their place.
    fireEvent.change(screen.getByLabelText(m.import_paste()), {
      target: { value: 'fecha,concepto,importe\n2026-11-22,Otra Tienda,-3.00\n2026-11-23,Ultima,-4.00' },
    });
    await waitFor(() => expect(contactSelect('Mercadona').value).toBe('mercadona'));
    expect(contactSelect('Farmacia').value).toBe('');
  });

  it('assigns one contact to every imported row in bulk', async () => {
    renderPage();
    await loadStatement();

    fireEvent.change(screen.getByLabelText(m.contact_bulk()), { target: { value: 'bar-pepe' } });
    expect(contactSelect('Mercadona').value).toBe('bar-pepe');
    expect(contactSelect('Farmacia').value).toBe('bar-pepe');

    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 2 }) }));
    await waitFor(() => expect(submittedRows()).toBeTruthy());
    expect(submittedRows()?.map((row) => row.counterpartyId)).toEqual(['bar-pepe', 'bar-pepe']);
  });
});
