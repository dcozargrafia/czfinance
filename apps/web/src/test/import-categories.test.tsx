import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '#/features/categories/categories-api';
import { ImportPage } from '#/features/transactions/import-page';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('#/features/accounts/sources', () => ({
  useOpenSources: () => ({
    sources: [{ key: 'product:p1', ref: { type: 'product', id: 'p1' }, label: 'Account', currency: 'EUR' }],
  }),
}));
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({ label, onChange }: { label: string; onChange: (key: string) => void }) => (
    <button onClick={() => onChange('product:p1')}>{label}</button>
  ),
}));
// Radix selects need a browser; a native one carries the choice the same way.
vi.mock('#/features/categories/category-select', () => ({
  CategorySelect: ({
    label,
    categories,
    value,
    onChange,
    emptyLabel,
  }: {
    label: string;
    categories: Category[];
    value: string;
    onChange: (categoryId: string) => void;
    emptyLabel: string;
  }) => (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </select>
  ),
}));

const CATEGORIES = [
  { id: 'food', kind: 'expense', name: 'Food', systemKey: null, icon: null, color: null },
  { id: 'home', kind: 'expense', name: 'Home', systemKey: null, icon: null, color: null },
  { id: 'salary', kind: 'income', name: 'Salary', systemKey: null, icon: null, color: null },
];

const previewRow = (over: Record<string, unknown>) => ({
  type: 'expense',
  amount: 10,
  occurredAt: '2026-11-20',
  description: null,
  categoryId: 'other',
  categoryName: 'Other expenses',
  suggestedTitle: null,
  suggestedCategoryId: null,
  duplicate: false,
  possibleDuplicate: false,
  bills: [],
  transfers: [],
  ...over,
});
const bill = {
  key: 'due:netflix:2026-11-20',
  name: 'Netflix',
  dueOn: '2026-11-20',
  recordedOn: null,
  amount: 10,
  suggested: true,
};
const ROWS = [
  previewRow({ title: 'MERCADONA', suggestedCategoryId: 'food' }),
  previewRow({ title: 'FARMACIA' }),
  previewRow({ title: 'NOMINA', type: 'income', categoryName: 'Other income' }),
  previewRow({ title: 'NETFLIX', bills: [bill], suggestedCategoryId: 'home' }),
  previewRow({ title: 'REPETIDO', duplicate: true, suggestedCategoryId: 'food' }),
  // Its category was deleted after the preview was read.
  previewRow({ title: 'IKEA', suggestedCategoryId: 'gone' }),
];
const CSV = `fecha,concepto,importe
2026-11-20,MERCADONA,-10.00
2026-11-20,FARMACIA,-10.00
2026-11-20,NOMINA,10.00
2026-11-20,NETFLIX,-10.00
2026-11-20,REPETIDO,-10.00
2026-11-20,IKEA,-10.00`;

const isDryRun = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;
const field = (title: string) => screen.getByLabelText(m.inbox_category_row({ title })) as HTMLSelectElement;
const tick = (title: string) => screen.getByRole('checkbox', { name: m.inbox_select_row({ title }) });
const paste = (value: string) =>
  fireEvent.change(screen.getByLabelText(m.import_paste()), {
    target: { value },
  });

async function openPreview() {
  respond('categories.$get', CATEGORIES);
  respond('transactions.import.$post', { created: 0, settledIncomes: [], joined: 0, skipped: 0, rows: ROWS }, isDryRun);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ImportPage />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
  fireEvent.click(screen.getByText(m.label_source()));
  paste(CSV);
  await waitFor(() => expect(field('MERCADONA').options.length).toBeGreaterThan(1));
}

const submitted = () =>
  calls
    .filter((entry) => entry.path.endsWith('transactions.import.$post') && !isDryRun(entry.args))
    .flatMap((entry) => (entry.args[0] as { json: { rows: { title?: string; categoryId?: string }[] } }).json.rows)
    .map((row) => [row.title, row.categoryId]);

describe('categories in the import preview (#175)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('proposes the learned category, offers only the kind of the row, and imports each choice', async () => {
    await openPreview();
    expect(field('MERCADONA').value).toBe('food');
    expect(screen.getAllByText(m.inbox_suggested())).toHaveLength(1);
    expect(field('FARMACIA').value).toBe('');
    expect(field('IKEA').value).toBe('');
    expect(within(field('NOMINA')).queryByRole('option', { name: 'Food' })).toBeNull();
    // A bill takes its own category, and a duplicate is not imported.
    for (const title of ['NETFLIX', 'REPETIDO']) {
      expect(screen.queryByLabelText(m.inbox_category_row({ title }))).toBeNull();
      expect(screen.queryByRole('checkbox', { name: m.inbox_select_row({ title }) })).toBeNull();
    }

    fireEvent.change(field('FARMACIA'), { target: { value: 'home' } });
    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 5 }) }));
    await waitFor(() =>
      expect(submitted()).toEqual([
        ['MERCADONA', 'food'],
        ['FARMACIA', 'home'],
        ['NOMINA', undefined],
        ['NETFLIX', undefined],
        ['IKEA', undefined],
      ]),
    );
  });

  it('gives the ticked rows one category per kind, and leaves a kind without a choice as it was', async () => {
    await openPreview();
    fireEvent.click(screen.getByRole('checkbox', { name: m.import_select_all() }));
    fireEvent.click(tick('IKEA'));
    expect(screen.getByText(m.selection_count({ count: 3 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: m.label_category() }));
    expect(screen.getByLabelText(m.inbox_bulk_income())).toBeTruthy();
    fireEvent.change(screen.getByLabelText(m.inbox_bulk_expense()), { target: { value: 'home' } });
    fireEvent.click(screen.getByRole('button', { name: m.category_change() }));

    expect(['MERCADONA', 'FARMACIA', 'NOMINA', 'IKEA'].map((title) => field(title).value)).toEqual([
      'home',
      'home',
      '',
      '',
    ]);
    expect(screen.queryByText(m.inbox_suggested())).toBeNull();
    expect(screen.queryByRole('button', { name: m.selection_clear() })).toBeNull();
  });

  it('drops the choices and the ticks with another statement', async () => {
    await openPreview();
    fireEvent.change(field('MERCADONA'), { target: { value: 'home' } });
    fireEvent.click(tick('FARMACIA'));
    paste(`${CSV}\n`);
    await waitFor(() => expect(field('MERCADONA').value).toBe('food'));
    expect((tick('FARMACIA') as HTMLInputElement).checked).toBe(false);
  });

  const refund = (title: string) =>
    screen.queryByRole('checkbox', { name: `${m.transactions_refund_toggle()}: ${title}` }) as HTMLInputElement | null;
  const sentRows = () =>
    calls
      .filter((entry) => entry.path.endsWith('transactions.import.$post') && !isDryRun(entry.args))
      .flatMap((entry) => (entry.args[0] as { json: { rows: Record<string, unknown>[] } }).json.rows);

  it('imports an income as a refund only when the user says so, in an expense category (#253)', async () => {
    await openPreview();
    expect(refund('MERCADONA')).toBeNull();
    expect(refund('NOMINA')!.checked).toBe(false);
    fireEvent.click(refund('NOMINA')!);
    expect(within(field('NOMINA')).queryByRole('option', { name: 'Salary' })).toBeNull();

    // The picker for many rows follows the mark: with an expense beside it, only one kind is left.
    fireEvent.click(tick('NOMINA'));
    fireEvent.click(tick('FARMACIA'));
    fireEvent.click(screen.getByRole('button', { name: m.label_category() }));
    expect(screen.queryByLabelText(m.inbox_bulk_income())).toBeNull();
    fireEvent.change(screen.getByLabelText(m.inbox_bulk_expense()), { target: { value: 'home' } });
    fireEvent.click(screen.getByRole('button', { name: m.category_change() }));
    expect(field('NOMINA').value).toBe('home');

    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 5 }) }));
    await waitFor(() => expect(sentRows()).toHaveLength(5));
    expect(sentRows().filter((row) => row.refund)).toEqual([
      expect.objectContaining({ title: 'NOMINA', type: 'income', refund: true, categoryId: 'home' }),
    ]);
  });

  it('reads the mark of a file the app exported, and lets the user take it away (#253)', async () => {
    await openPreview();
    paste(
      CSV.replace('importe', 'importe,tipo')
        .replaceAll(',-10.00', ',-10.00,expense')
        .replace(',10.00', ',10.00,refund'),
    );
    await waitFor(() => expect(refund('NOMINA')?.checked).toBe(true));
    fireEvent.click(refund('NOMINA')!);
    await waitFor(() =>
      expect((screen.getByRole('button', { name: m.import_submit({ count: 5 }) }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 5 }) }));
    await waitFor(() => expect(sentRows()).toHaveLength(5));
    expect(sentRows().some((row) => row.refund)).toBe(false);
  });
});
