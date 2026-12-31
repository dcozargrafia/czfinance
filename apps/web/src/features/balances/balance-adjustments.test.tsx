import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { m } from '#/shared/i18n';
import { calls, fail, resetApi, respond } from '#/test/fake-api';
import { useSourceAdjustments } from './adjustments-api';
import { BalanceAdjustments } from './balance-adjustments';
import { announcement } from './opening-announcement';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix dialogs need a browser; the flow under test is the form, so render it inline.
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ children, trigger }: { children: (close: () => void) => ReactNode; trigger: ReactNode }) => (
    <>
      {trigger}
      {children(() => {})}
    </>
  ),
}));

const source = { type: 'product', id: 'p1' } as const;
const row = { source, currency: 'EUR', note: null, adjustedAt: '2026-12-15T15:00:00Z' };
const LIST = [
  { ...row, id: 'later', observedBalance: 1000, delta: -99_000, isOpening: false },
  { ...row, id: 'first', observedBalance: 100_000, delta: 100_000, isOpening: true },
];
const today = (balance: number) => ({
  currency: 'EUR',
  cardCurrency: null,
  current: { balance: 100_000, cardTotal: null },
  corrected: { balance, cardTotal: null },
});
const PREVIEW = 'balance-adjustments.:id.correction.$get';
const PATCH = 'balance-adjustments.:id.$patch';

function List({ closed }: { closed: boolean }) {
  return <BalanceAdjustments adjustments={useSourceAdjustments(source)} closed={closed} />;
}

function renderList(closed = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <List closed={closed} />
    </QueryClientProvider>,
  );
}
const input = () => screen.getByRole<HTMLInputElement>('spinbutton');
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: m.action_save() });

describe('balance adjustments of a source', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(cleanup);

  it('lists them all and offers the correction only on the opening', async () => {
    respond('balance-adjustments.$get', LIST);
    renderList();
    expect(await screen.findByText(m.adjustment_opening())).toBeTruthy();
    expect(screen.getByText(m.adjustment_difference({ amount: '−€99,000' }))).toBeTruthy();
    expect(screen.getAllByRole('button', { name: m.opening_correct() })).toHaveLength(1);
  });

  it('offers no correction on a closed source, and shows no section without adjustments', async () => {
    respond('balance-adjustments.$get', LIST);
    renderList(true);
    expect(await screen.findByText(m.adjustment_opening())).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.opening_correct() })).toBeNull();
    cleanup();

    respond('balance-adjustments.$get', []);
    renderList();
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(screen.queryByText(m.source_adjustments())).toBeNull();
  });

  it('announces today before saving and sends what it announced', async () => {
    respond('balance-adjustments.$get', LIST);
    respond(
      PREVIEW,
      today(1000),
      ([args]) => (args as { query: { observedBalance: string } }).query.observedBalance === '1000',
    );
    renderList();
    await screen.findByText(m.adjustment_opening());
    fireEvent.change(input(), { target: { value: '1000' } });
    expect(save().disabled).toBe(true);

    expect(await screen.findByText(m.opening_today_moves({ amount: '€1,000', current: '€100,000' }))).toBeTruthy();
    fireEvent.submit(input().closest('form')!);
    await waitFor(() => expect(calls.some((call) => call.path.endsWith(PATCH))).toBe(true));
    expect(calls.find((call) => call.path.endsWith(PATCH))!.args[0]).toEqual({
      param: { id: 'first' },
      json: { observedBalance: 1000, announced: { balance: 1000, cardTotal: null } },
    });
  });

  it('keeps what was typed and announces the new balance when today moved meanwhile', async () => {
    respond('balance-adjustments.$get', LIST);
    respond(PREVIEW, today(1000));
    fail(PATCH, 409, 'balance_changed', 'The balance moved');
    renderList();
    await screen.findByText(m.adjustment_opening());
    fireEvent.change(input(), { target: { value: '1000' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    respond(PREVIEW, today(990));
    fireEvent.submit(input().closest('form')!);

    expect(await screen.findByText(m.opening_today_moves({ amount: '€990', current: '€100,000' }))).toBeTruthy();
    expect(screen.getByText('The balance moved')).toBeTruthy();
    expect(input().value).toBe('1000');
    expect(save().disabled).toBe(false);
  });
});

describe('what a correction announces', () => {
  const card = { currency: 'USD', cardCurrency: 'COP' };
  it("adds the card's total when the debt is in another currency", () => {
    setLocale('en', { reload: false });
    const lines = announcement({
      ...card,
      current: { balance: 120, cardTotal: 160_000 },
      corrected: { balance: 120, cardTotal: 400_000 },
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('stays');
    expect(lines[1]).toContain('400,000');
  });

  it('says one figure when the total is the debt itself', () => {
    const figure = { balance: 120, cardTotal: 120 };
    expect(announcement({ currency: 'COP', cardCurrency: 'COP', current: figure, corrected: figure })).toHaveLength(1);
  });
});
