import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, resetApi, respond } from '#/test/fake-api';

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

const account = (id: string, bank: string, ibanLast4: string, rows: unknown[]) => ({
  linkId: `link-${id}`,
  bank,
  displayName: null,
  ibanLast4,
  productId: `product-${id}`,
  currency: 'EUR',
  rows,
});

function renderPage(inbox: unknown) {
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

describe('an inbox with more than 25 waiting (#282)', () => {
  beforeEach(resetApi);
  afterEach(cleanup);

  const many = (prefix: string, count: number, over: Record<string, unknown> = {}) =>
    Array.from({ length: count }, (_, index) =>
      row({ id: `${prefix}${index + 1}`, title: `${prefix}${index + 1}`, ...over }),
    );
  const inboxOf = (first: unknown[], second: unknown[]) => ({
    pending: first.length + second.length,
    pairs: [],
    groups: [account('openbank', 'Openbank', '1332', first), account('caixabank', 'CaixaBank', '5766', second)],
  });
  const LONG = inboxOf(many('a', 30), many('b', 4));
  const tick = (title: string) =>
    screen.queryByRole('checkbox', { name: m.inbox_select_row({ title }) }) as HTMLInputElement | null;
  const seeMore = () => screen.queryByRole('button', { name: m.action_see_more() });
  const button = (name: string) => screen.findByRole('button', { name });
  const sent = (path: string) => (call(path)!.args[0] as { json: { rowIds: string[] } }).json.rowIds;
  const refresh = async (client: QueryClient, inbox: unknown) => {
    respond('bank-sync.inbox.$get', inbox);
    await client.invalidateQueries({ queryKey: ['bank-sync'] });
  };

  it('shows 25, names what is missing, and reaches every row', async () => {
    renderPage(LONG);
    await screen.findByText(m.list_more_shown({ count: 25 }));
    expect(tick('a25')).toBeTruthy();
    expect(tick('a26')).toBeNull();
    expect(
      screen.getByText(m.inbox_account_shown({ account: 'Openbank •••• 1332', shown: 25, total: 30 })),
    ).toBeTruthy();
    expect(screen.getByText(m.inbox_accounts_next({ accounts: 'CaixaBank •••• 5766 (4)' }))).toBeTruthy();

    fireEvent.click(seeMore()!);
    await waitFor(() => expect(tick('b4')).toBeTruthy());
    expect(seeMore()).toBeNull();
    // The button is gone: the keyboard goes on from the first row it brought.
    expect(document.activeElement).toBe(tick('a26'));
  });

  it('ticks only the rows on screen, and keeps ticks and titles after "See more"', async () => {
    renderPage(LONG);
    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_shown({ account: 'Openbank •••• 1332' }) }),
    );
    expect(await button(m.inbox_accept({ count: 25 }))).toBeTruthy();
    const title = () => screen.getByLabelText(m.title_row({ title: 'a1' })) as HTMLTextAreaElement;
    fireEvent.change(title(), { target: { value: 'Alquiler' } });

    fireEvent.click(seeMore()!);
    await waitFor(() => expect(tick('a26')).toBeTruthy());
    expect(tick('a25')!.checked).toBe(true);
    expect(tick('a26')!.checked).toBe(false);
    expect(title().value).toBe('Alquiler');
    expect(await button(m.inbox_accept({ count: 25 }))).toBeTruthy();
  });

  it('brings the next rows once the ones on screen are dismissed', async () => {
    renderPage(LONG);
    fireEvent.click(
      await screen.findByRole('checkbox', { name: m.inbox_select_shown({ account: 'Openbank •••• 1332' }) }),
    );
    respond('inbox.dismiss.$post', { dismissed: 25 });
    respond('bank-sync.inbox.$get', inboxOf(many('a', 30).slice(25), many('b', 4)));
    fireEvent.click(await button(m.inbox_dismiss({ count: 25 })));

    await waitFor(() => expect(tick('b4')).toBeTruthy());
    expect(tick('a26')).toBeTruthy();
    expect(seeMore()).toBeNull();
  });

  it('leaves a ticked row out of the actions while a refresh keeps it off screen', async () => {
    const client = renderPage(LONG);
    await screen.findByText(m.list_more_shown({ count: 25 }));
    fireEvent.click(tick('a1')!);
    fireEvent.click(tick('a25')!);
    expect(await button(m.inbox_accept({ count: 2 }))).toBeTruthy();

    await refresh(client, inboxOf([...many('new', 1), ...many('a', 30)], many('b', 4)));
    respond('inbox.accept.$post', { accepted: 1, skipped: [], settledIncomes: [] });
    fireEvent.click(await button(m.inbox_accept({ count: 1 })));
    await waitFor(() => expect(call('inbox.accept.$post')).toBeTruthy());
    expect(sent('inbox.accept.$post')).toEqual(['a1']);
  });

  it('offers a transfer whose rows are not on screen', async () => {
    const inbox = inboxOf(
      [...many('a', 30), row({ id: 'out', pairRowId: 'in' })],
      [...many('b', 4), row({ id: 'in', type: 'income', pairRowId: 'out' })],
    );
    const pair = {
      expenseRowId: 'out',
      incomeRowId: 'in',
      amountCents: 4550,
      currency: 'EUR',
      from: { bank: 'Openbank', ibanLast4: '1332' },
      to: { bank: 'CaixaBank', ibanLast4: '5766' },
    };
    renderPage({ ...inbox, pairs: [pair] });
    expect(await button(m.inbox_pair_accept())).toBeTruthy();
    expect(screen.getByText(m.list_more_shown({ count: 25 }))).toBeTruthy();
  });

  it('is as long as it was left when the user comes back', async () => {
    const client = renderPage(LONG);
    await screen.findByText(m.list_more_shown({ count: 25 }));
    fireEvent.click(seeMore()!);
    await waitFor(() => expect(tick('b4')).toBeTruthy());
    cleanup();
    render(
      <QueryClientProvider client={client}>
        <InboxPage />
      </QueryClientProvider>,
      { wrapper: AppUiStrings },
    );
    expect(tick('b4')).toBeTruthy();
    // Only a tap moves the focus.
    expect(document.activeElement).toBe(document.body);
  });
});
