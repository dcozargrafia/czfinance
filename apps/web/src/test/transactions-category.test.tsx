import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '#/features/categories/categories-api';
import type { Transaction } from '#/features/transactions/transactions-api';
import { TransactionsSelection } from '#/features/transactions/transactions-selection';
import { useSelectionMode } from '#/features/transactions/use-selection-mode';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
// Radix selects need a browser; a native one carries the choice the same way.
vi.mock('#/features/categories/category-select', () => ({
  CategorySelect: ({
    label,
    categories,
    value,
    onChange,
  }: {
    label: string;
    categories: Category[];
    value: string;
    onChange: (categoryId: string) => void;
  }) => (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="" />
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </select>
  ),
}));

const movement = (id: string, over: Partial<Transaction> = {}): Transaction => ({
  id,
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  primaryAmount: null,
  primaryCurrency: null,
  source: { type: 'product', id: 'p1', name: 'Main', bankName: 'Openbank', last4: '1332' },
  category: { id: 'other', name: 'Other expenses', system: true },
  title: id,
  description: null,
  installmentMonths: null,
  transferId: null,
  recurringExpenseId: null,
  reopensDueOn: null,
  statementFullText: null,
  bankCharge: null,
  occurredAt: '2026-12-01T10:00:00.000Z',
  excluded: false,
  refund: false,
  ...over,
});

function Harness({ movements }: { movements: Transaction[] }) {
  const listRef = useRef<HTMLElement>(null);
  const mode = useSelectionMode(listRef);
  const { selection } = mode;
  return (
    <>
      <button
        onClick={() => {
          mode.start();
          selection.toggleAll(
            'all',
            movements.map((row) => row.id),
          );
        }}
      >
        tick all
      </button>
      <TransactionsSelection
        mode={mode}
        picked={movements.filter((row) => selection.ids.includes(row.id))}
        listRef={listRef}
      />
    </>
  );
}

async function openDialog(movements: Transaction[]) {
  respond('categories.$get', [
    { id: 'food', kind: 'expense', name: 'Food', systemKey: null, icon: null, color: null },
    { id: 'salary', kind: 'income', name: 'Salary', systemKey: null, icon: null, color: null },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Harness movements={movements} />
    </QueryClientProvider>,
    { wrapper: AppUiStrings },
  );
  fireEvent.click(screen.getByText('tick all'));
  fireEvent.click(screen.getByRole('button', { name: m.label_category() }));
}

const choose = async (label: string, name: string, value: string) => {
  await screen.findByRole('option', { name });
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const apply = () => screen.getByRole('button', { name: m.category_change() }) as HTMLButtonElement;
const sent = () => calls.filter((entry) => entry.path.endsWith('transactions.category.$post')).map((e) => e.args[0]);

describe('changing the category of the ticked movements (#175)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('sends one category per kind in one write, without the movements of a transfer', async () => {
    respond('transactions.category.$post', { updated: 2 });
    await openDialog([movement('a'), movement('b', { type: 'income' }), movement('fee', { transferId: 't1' })]);
    expect(screen.getByText(m.category_change_transfer())).toBeTruthy();
    expect(apply().disabled).toBe(true);
    await choose(m.inbox_bulk_expense(), 'Food', 'food');
    await choose(m.inbox_bulk_income(), 'Salary', 'salary');
    fireEvent.click(apply());

    await waitFor(() => expect(sent()).toEqual([{ json: { ids: ['a', 'b'], expense: 'food', income: 'salary' } }]));
    await waitFor(() => expect(screen.queryByRole('button', { name: m.label_category() })).toBeNull());
  });

  it('offers only the kinds that are ticked, and none for a transfer alone', async () => {
    await openDialog([movement('fee', { transferId: 't1' })]);
    expect(screen.queryByLabelText(m.inbox_bulk_expense())).toBeNull();
    expect(screen.queryByLabelText(m.inbox_bulk_income())).toBeNull();
    expect(screen.getByText(m.category_change_transfer())).toBeTruthy();
    expect(apply().disabled).toBe(true);
  });

  it('keeps the dialog and the ticks when the change is refused', async () => {
    fail('transactions.category.$post', 404, 'category_not_found', 'Category not found');
    await openDialog([movement('a')]);
    await choose(m.inbox_bulk_expense(), 'Food', 'food');
    fireEvent.click(apply());
    expect((await screen.findByRole('alert')).textContent).toBe('Category not found');
    expect(screen.getByLabelText(m.inbox_bulk_expense())).toBeTruthy();
  });

  it('offers a ticked refund the expense categories (#253)', async () => {
    respond('transactions.category.$post', { updated: 1 });
    await openDialog([movement('back', { type: 'income', refund: true })]);
    expect(screen.queryByLabelText(m.inbox_bulk_income())).toBeNull();
    await choose(m.inbox_bulk_expense(), 'Food', 'food');
    fireEvent.click(apply());
    await waitFor(() => expect(sent()).toEqual([{ json: { ids: ['back'], expense: 'food' } }]));
  });
});
