import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  useCreateTransaction,
  useImportPreview,
  useImportTransactions,
  type ImportInput,
  type NewTransaction,
} from '#/features/transactions/transactions-api';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const movement: NewTransaction = {
  type: 'expense',
  amount: 4.5,
  source: { type: 'cash_wallet', id: 'w1' },
  categoryId: 'c1',
};

const statement: ImportInput = {
  source: { type: 'product', id: 'p1' },
  rows: [{ type: 'expense', amount: 1_000, occurredAt: '2026-01-01' }],
  dryRun: true,
};

const callTo = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('writing a movement', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('posts the movement to the transactions endpoint', async () => {
    const { result } = renderHook(() => useCreateTransaction(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(movement);
    });
    expect(callTo('transactions.$post')?.args[0]).toEqual({ json: movement });
  });
});

describe('importing a statement', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  it('previews with a dry run before anything is written', async () => {
    const { result } = renderHook(() => useImportPreview(statement), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const call = calls.find((entry) => entry.path.endsWith('transactions.import.$post'));
    expect((call?.args[0] as { json: ImportInput }).json.dryRun).toBe(true);
  });

  it('commits the same rows with the dry run off', async () => {
    respond('transactions.import.$post', { settledIncomes: [] });
    const { result } = renderHook(() => useImportTransactions(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ ...statement, dryRun: false });
    });
    const committed = calls.filter((entry) => entry.path.endsWith('transactions.import.$post'));
    expect((committed.at(-1)?.args[0] as { json: ImportInput }).json).toEqual({ ...statement, dryRun: false });
  });
});
