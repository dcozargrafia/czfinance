import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAcceptRows } from '#/features/bank-sync/inbox-api';
import type { ExpectedIncome } from '#/features/expected-incomes/expected-incomes-api';
import { IncomeRow } from '#/features/expected-incomes/income-management';
import { PendingIncomes, pendingIncomes } from '#/features/recurring-expenses/pending-incomes';
import { useCreateTransaction, useImportTransactions } from '#/features/transactions/transactions-api';
import { formatDay, formatShortDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const DUE = '2026-11-05';
const SALARY: ExpectedIncome = {
  id: 'salary',
  name: 'Salary',
  amount: 2000,
  currency: 'EUR',
  frequency: 'monthly',
  nextOn: DUE,
  anchorOn: DUE,
  undoableSkip: null,
  lastArrival: null,
};
const SETTLED = { id: 'salary', name: 'Salary', amount: 2000, currency: 'EUR', dueOn: DUE, nextOn: '2026-12-05' };
const SAID = m.incomes_settled({ incomes: `Salary (${formatShortDay(DUE)})` });

function show(content: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AppUiStrings>{content}</AppUiStrings>
    </QueryClientProvider>,
  );
}

const sent = (path: string) => calls.find((entry) => entry.path.endsWith(path))?.args[0];
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** Presses Undo on the toast that said `message`. */
async function undoFromToast(message: string) {
  const shown = () => vi.mocked(toast.success).mock.calls.find(([text]) => text === message);
  await waitFor(() => expect(shown()).toBeTruthy());
  (shown()![1] as unknown as { action: { onClick: () => void } }).action.onClick();
  await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_undone()));
}

describe('what happened to an expected income (#247)', () => {
  beforeEach(() => {
    resetApi();
    respond('incomes.:id.reopen.$post', { id: 'salary', nextOn: DUE });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('asks about the ones whose date came, late or today, and no other', () => {
    const on = (id: string, nextOn: string | null) => ({ ...SALARY, id, nextOn });
    const waiting = pendingIncomes([
      on('late', DUE),
      on('today', today()),
      on('ahead', '2999-01-01'),
      on('done', null),
    ]);
    expect(waiting.map(({ id }) => id)).toEqual(['late', 'today']);
    show(<PendingIncomes items={waiting} />);
    expect(screen.getAllByText(m.incomes_late())).toHaveLength(1);
  });

  it('is not coming, and back', async () => {
    respond('incomes.:id.skip.$post', { id: 'salary', skippedOn: DUE, nextOn: '2026-12-05' });
    show(<PendingIncomes items={[SALARY]} />);
    press(m.incomes_not_coming_for({ name: 'Salary' }));
    await undoFromToast(m.incomes_skipped({ date: formatDay(DUE) }));
    expect(sent('skip.$post')).toEqual({ param: { id: 'salary' }, json: { dueOn: DUE } });
    expect(sent('reopen.$post')).toEqual({ param: { id: 'salary' }, json: { dueOn: DUE } });
  });

  it('arrived as an income already recorded, and back', async () => {
    respond('candidates.$get', [{ id: 'tx', title: 'ACME', amount: 1900, currency: 'EUR', day: '2026-11-18' }]);
    respond('incomes.:id.arrival.$post', SETTLED);
    show(<PendingIncomes items={[SALARY]} />);
    press(m.incomes_arrived_for({ name: 'Salary' }));
    fireEvent.click(await screen.findByRole('button', { name: `${m.incomes_arrived_this()}: ACME` }));
    await undoFromToast(SAID);
    expect(sent('arrival.$post')).toEqual({ param: { id: 'salary' }, json: { transactionId: 'tx', dueOn: DUE } });
  });

  it('keeps the way back on its row', async () => {
    const lastArrival = { transactionId: 'tx', dueOn: DUE, day: DUE, amount: 2000 };
    show(<IncomeRow income={{ ...SALARY, nextOn: '2999-12-05', lastArrival }} />);
    press(m.incomes_not_this_for({ name: 'Salary' }));
    await waitFor(() => expect(sent('reopen.$post')).toEqual({ param: { id: 'salary' }, json: { dueOn: DUE } }));
  });

  // The app matched it by itself, so whatever recorded the income has to say so.
  const writes = [
    ['a new movement', 'transactions.$post', { settledIncome: SETTLED }, useCreateTransaction],
    ['an import', 'transactions.import.$post', { settledIncomes: [SETTLED] }, useImportTransactions],
    ['the inbox', 'inbox.accept.$post', { settledIncomes: [SETTLED], accepted: 1, skipped: [] }, useAcceptRows],
  ] as const;
  for (const [from, path, answer, useWrite] of writes)
    it(`says so when ${from} settles one, with the way back`, async () => {
      respond(path, answer);
      function Write() {
        const write = useWrite() as unknown as { mutate: (json: object) => void };
        return <button onClick={() => write.mutate({})}>write</button>;
      }
      show(<Write />);
      press('write');
      await undoFromToast(SAID);
      expect(sent('reopen.$post')).toEqual({ param: { id: 'salary' }, json: { dueOn: DUE } });
    });
});
