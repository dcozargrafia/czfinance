import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import type { Category } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix selects need a browser; a native select carries the choice the same way, so the flow under
// test (what is preselected, marked and sent) is what these tests read.
vi.mock('#/features/categories/category-select', () => ({
  CategorySelect: ({
    id,
    label,
    categories,
    value,
    onChange,
    emptyLabel,
  }: {
    id: string;
    label: string;
    categories: Category[];
    value: string;
    onChange: (categoryId: string) => void;
    emptyLabel: string;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{emptyLabel}</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </label>
  ),
}));

const CATEGORIES = [
  { id: 'cat-food', kind: 'expense', name: 'Food', systemKey: null, icon: 'utensils', color: 'moss' },
  { id: 'cat-home', kind: 'expense', name: 'Home', systemKey: null, icon: 'house', color: 'ocean' },
  { id: 'cat-salary', kind: 'income', name: 'Salary', systemKey: null, icon: 'briefcase', color: 'signal' },
  { id: 'cat-freelance', kind: 'income', name: 'Freelance', systemKey: null, icon: 'wallet', color: 'sand' },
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
  bills: [],
  transfers: [],
  pairRowId: null,
  absorbedInto: null,
  suggestedCategoryId: null,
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
        row({ id: 'row-exp', title: 'Mercadona', suggestedCategoryId: 'cat-food' }),
        row({ id: 'row-other', title: 'Farmacia' }),
        row({ id: 'row-dup', title: 'Ya registrado', duplicate: true, suggestedCategoryId: 'cat-food' }),
        row({ id: 'row-leg', title: 'Transferencia', pairRowId: 'row-leg-other' }),
        row({ id: 'row-inc', type: 'income', amountCents: 120000, title: 'Nomina', suggestedCategoryId: 'cat-salary' }),
      ],
    },
  ],
};

function renderPage() {
  respond('bank-sync.inbox.$get', ROWS);
  respond('categories.$get', CATEGORIES);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <InboxPage />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('categories in the review inbox', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('preselects and marks the suggestion, offers only the row kind, and hides transfer legs and duplicates (S1, S6, S7)', async () => {
    renderPage();

    const mercadona = (await screen.findByLabelText(m.inbox_category_row({ title: 'Mercadona' }))) as HTMLSelectElement;
    await waitFor(() => expect(mercadona.options.length).toBeGreaterThan(1));
    expect(mercadona.value).toBe('cat-food');
    expect(within(mercadona).getByRole('option', { name: 'Food' })).toBeTruthy();
    expect(within(mercadona).getByRole('option', { name: 'Home' })).toBeTruthy();
    expect(within(mercadona).queryByRole('option', { name: 'Salary' })).toBeNull();
    expect(within(mercadona).getByRole('option', { name: m.category_other_expense() })).toBeTruthy();
    expect(within(mercadona.closest('li')!).getByText(m.inbox_suggested())).toBeTruthy();

    // A new counterparty with no history stays empty, with no suggested mark (S9).
    const farmacia = screen.getByLabelText(m.inbox_category_row({ title: 'Farmacia' })) as HTMLSelectElement;
    expect(farmacia.value).toBe('');
    expect(within(farmacia.closest('li')!).queryByText(m.inbox_suggested())).toBeNull();

    // The income row offers only income categories.
    const nomina = screen.getByLabelText(m.inbox_category_row({ title: 'Nomina' })) as HTMLSelectElement;
    expect(nomina.value).toBe('cat-salary');
    expect(within(nomina).queryByRole('option', { name: 'Food' })).toBeNull();
    expect(within(nomina).getByRole('option', { name: 'Freelance' })).toBeTruthy();

    // Transfer legs and duplicates carry no category selector at all (D3).
    expect(screen.queryByLabelText(m.inbox_category_row({ title: 'Transferencia' }))).toBeNull();
    expect(screen.queryByLabelText(m.inbox_category_row({ title: 'Ya registrado' }))).toBeNull();
  });

  it('sends the changed category on accept and leaves an empty row to Other (S1, S8, S9)', async () => {
    respond('bank-sync.inbox.accept.$post', { accepted: 2, settledIncomes: [], skipped: [] });
    renderPage();

    const mercadona = (await screen.findByLabelText(m.inbox_category_row({ title: 'Mercadona' }))) as HTMLSelectElement;
    await waitFor(() => expect(mercadona.options.length).toBeGreaterThan(1));
    fireEvent.change(mercadona, { target: { value: 'cat-home' } });
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Mercadona' }) }));
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Farmacia' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 2 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: { rowIds: ['row-exp', 'row-other'], categoryIds: { 'row-exp': 'cat-home' } },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_inbox_accepted({ count: 2 })));
  });

  it('assigns one category to the ticked rows of each kind, overriding their suggestions (S1, S8)', async () => {
    respond('bank-sync.inbox.accept.$post', { accepted: 3, settledIncomes: [], skipped: [] });
    renderPage();

    await screen.findByLabelText(m.inbox_category_row({ title: 'Mercadona' }));
    for (const title of ['Mercadona', 'Farmacia', 'Nomina'])
      fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title }) }));

    fireEvent.click(screen.getByRole('button', { name: m.selection_more() }));
    // Mixed kinds get one bulk picker per kind, so an expense category never lands on an income.
    const bulkExpense = screen.getByLabelText(m.inbox_bulk_expense()) as HTMLSelectElement;
    const bulkIncome = screen.getByLabelText(m.inbox_bulk_income()) as HTMLSelectElement;
    expect(within(bulkIncome).queryByRole('option', { name: 'Food' })).toBeNull();
    fireEvent.change(bulkExpense, { target: { value: 'cat-home' } });
    fireEvent.change(bulkIncome, { target: { value: 'cat-freelance' } });

    expect(bulkExpense.value).toBe('cat-home');
    // The open sheet hides the page from a screen reader, so it closes before the rest.
    fireEvent.click(screen.getAllByRole('button', { name: m.action_close() })[0]!);

    // The bulk choice replaces the suggestion marks of the rows it covered.
    expect(
      within(screen.getByLabelText(m.inbox_category_row({ title: 'Mercadona' })).closest('li')!).queryByText(
        m.inbox_suggested(),
      ),
    ).toBeNull();
    expect(
      within(screen.getByLabelText(m.inbox_category_row({ title: 'Nomina' })).closest('li')!).queryByText(
        m.inbox_suggested(),
      ),
    ).toBeNull();
    expect((screen.getByLabelText(m.inbox_category_row({ title: 'Nomina' })) as HTMLSelectElement).value).toBe(
      'cat-freelance',
    );

    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 3 }) }));
    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: {
        rowIds: ['row-exp', 'row-other', 'row-inc'],
        categoryIds: { 'row-exp': 'cat-home', 'row-other': 'cat-home', 'row-inc': 'cat-freelance' },
      },
    });
  });

  it('shows the API message when a chosen category is refused', async () => {
    fail('bank-sync.inbox.accept.$post', 404, 'category_not_found', m.error_category_not_found());
    renderPage();

    await screen.findByLabelText(m.inbox_category_row({ title: 'Mercadona' }));
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Mercadona' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(m.error_category_not_found());
  });

  it('accepts an income as a refund, in an expense category, when the user marks it (#253)', async () => {
    respond('bank-sync.inbox.accept.$post', { accepted: 1, settledIncomes: [], skipped: [] });
    renderPage();

    const nomina = (await screen.findByLabelText(m.inbox_category_row({ title: 'Nomina' }))) as HTMLSelectElement;
    await waitFor(() => expect(nomina.value).toBe('cat-salary'));
    const mark = (title: string) =>
      screen.queryByRole('checkbox', {
        name: `${m.transactions_refund_toggle()}: ${title}`,
      }) as HTMLInputElement | null;
    expect(mark('Mercadona')).toBeNull();
    expect(mark('Nomina')!.checked).toBe(false);
    fireEvent.click(mark('Nomina')!);

    // The income category it had is not one of a refund.
    expect(nomina.value).toBe('');
    expect(within(nomina).queryByRole('option', { name: 'Salary' })).toBeNull();
    fireEvent.change(nomina, { target: { value: 'cat-home' } });
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'Nomina' }) }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));

    await waitFor(() => expect(call('bank-sync.inbox.accept.$post')).toBeTruthy());
    expect(call('bank-sync.inbox.accept.$post')?.args[0]).toEqual({
      json: { rowIds: ['row-inc'], categoryIds: { 'row-inc': 'cat-home' }, refunds: ['row-inc'] },
    });
  });
});
