import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, Outlet, RouterProvider, createRootRoute, createRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { useTransactionPages } from '#/features/transactions/transactions-api';
import { parseTransactionsSearch } from '#/features/transactions/transactions-search';
import { useTransferPages } from '#/features/transfers/transfers-api';
import { getRouter } from '#/router';
import { m } from '#/shared/i18n';
import { invalidateFor } from '#/shared/invalidation';
import { MAX_RETURN_PAGES } from '#/shared/loaded-pages';
import { ListMore } from '#/shared/ui/list-more';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

// Only the server runtime has a request to read it from.
vi.mock('#/shared/page-nonce', () => ({ pageNonce: () => undefined }));

vi.mock('#/shared/api', () => import('#/test/fake-api'));

// The app's own router and queries over two bare lists: which pages are asked for is what is under test.
vi.mock('#/routeTree.gen', () => {
  const root = createRootRoute({ component: () => <Outlet /> });
  const transactions = createRoute({
    getParentRoute: () => root,
    path: '/transactions',
    validateSearch: parseTransactionsSearch,
    component: function Movements() {
      const { type, q } = transactions.useSearch();
      return <List query={useTransactionPages({ limit: 100, type: type === 'all' ? undefined : type, q })} />;
    },
  });
  const transfers = createRoute({
    getParentRoute: () => root,
    path: '/transfers',
    component: function Transfers() {
      return <List query={useTransferPages({ limit: 100 })} />;
    },
  });
  const other = createRoute({ getParentRoute: () => root, path: '/other', component: () => <p>elsewhere</p> });
  return { routeTree: root.addChildren([transactions, transfers, other]) };
});

type ListQuery = ReturnType<typeof useTransactionPages> | ReturnType<typeof useTransferPages>;

function List({ query }: { query: ListQuery }): ReactNode {
  return (
    <>
      <Link to="/transactions">the list</Link>
      <ul aria-busy={query.isPlaceholderData}>
        {query.data?.map(({ id }) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
      <ListMore query={query} shown={query.data?.length ?? 0} />
    </>
  );
}

type Query = { cursor?: string; type?: string; q?: string };
const queryOf = (args: unknown[]) => (args[0] as { query: Query }).query;
const listOf = ({ type, q }: Query) => q ?? type ?? 'every';

/** Endless pages of one row each: `every-1` gives the cursor `1`, and so on. Another filter is another list. */
function respondEndless(path: string, last = Infinity) {
  for (const list of ['every', 'expense', 'g', 'gy', 'gym']) {
    for (let page = 1; page <= 30; page += 1) {
      respond(
        path,
        { items: [{ id: `${list}-${page}` }], nextCursor: page < last ? String(page) : null },
        (args) => listOf(queryOf(args)) === list && (queryOf(args).cursor ?? '0') === String(page - 1),
      );
    }
  }
}

const asked = () =>
  calls
    .filter(({ path }) => path.endsWith('page.$get'))
    .map(({ args }) => `${listOf(queryOf(args))}-${Number(queryOf(args).cursor ?? 0) + 1}`);
const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent);
const upTo = (pages: number, list = 'every') => Array.from({ length: pages }, (_, index) => `${list}-${index + 1}`);

async function load() {
  const router = getRouter();
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(router.state.status).toBe('idle'));
  return router;
}

async function open(path: string) {
  // What a link or a typed address gives: an entry the router has not seen.
  window.history.pushState(null, '', path);
  const router = await load();
  await waitFor(() => expect(rows()).toHaveLength(1));
  return router;
}

async function seeMore(times: number) {
  for (let time = 0; time < times; time += 1) {
    const shown = rows().length;
    fireEvent.click(screen.getByRole('button', { name: m.action_see_more() }));
    await waitFor(() => expect(rows()).toHaveLength(shown + 1));
  }
}

/** The tab keeps its history entry and its storage, and loses the rest: router, cache and page. */
function reload() {
  window.dispatchEvent(new Event('pagehide'));
  cleanup();
  calls.length = 0;
  return load();
}

/** Long enough for a read asked twice to show. */
const quiet = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

describe('the pages of a list someone returns to (#284)', () => {
  beforeEach(() => {
    resetApi();
    sessionStorage.clear();
    setLocale('en', { reload: false });
    window.scrollTo = vi.fn();
    respondEndless('transactions.page.$get');
    respondEndless('transfers.page.$get');
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each(['/transactions', '/transfers'])('asks once for each page a reload of %s had', async (path) => {
    await open(path);
    await seeMore(3);
    await reload();
    await waitFor(() => expect(rows()).toEqual(upTo(4)));
    await quiet();
    expect(asked()).toEqual(upTo(4));
  });

  it('keeps them after a second reload, even one that comes before the rows', async () => {
    await open('/transactions');
    await seeMore(2);
    await reload();
    await reload();
    await waitFor(() => expect(rows()).toEqual(upTo(3)));
  });

  it('opens with one page from a new link, and on a reload of it', async () => {
    await open('/transactions');
    await seeMore(3);
    window.dispatchEvent(new Event('pagehide'));
    cleanup();
    calls.length = 0;
    await open('/transactions');
    await quiet();
    expect(asked()).toEqual(['every-1']);
    await reload();
    await waitFor(() => expect(rows()).toEqual(['every-1']));
    await quiet();
    expect(asked()).toEqual(['every-1']);
  });

  it('reads all of them again after a write, the ones asked for later too', async () => {
    await open('/transactions');
    await seeMore(1);
    const router = await reload();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await seeMore(1);
    calls.length = 0;
    const { queryClient } = router.options.context as { queryClient: Parameters<typeof invalidateFor>[0] };
    await act(() => invalidateFor(queryClient, 'money'));
    expect(asked()).toEqual(upTo(3));
    expect(rows()).toEqual(upTo(3));
  });

  it('repeats only the page that failed, once', async () => {
    await open('/transactions');
    await seeMore(2);
    fail('transactions.page.$get', 500, 'internal', 'Broken', (args) => queryOf(args).cursor === '1');
    await reload();
    expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toContain('Broken');
    await quiet();
    expect(asked()).toEqual(['every-1', 'every-2', 'every-2']);
  });

  it('stops where the list ends now, when rows were deleted', async () => {
    await open('/transactions');
    await seeMore(3);
    respondEndless('transactions.page.$get', 2);
    await reload();
    await waitFor(() => expect(rows()).toEqual(upTo(2)));
    await quiet();
    expect(asked()).toEqual(upTo(2));
  });

  it('never asks for more than the limit', async () => {
    await open('/transactions');
    await seeMore(MAX_RETURN_PAGES + 1);
    await reload();
    await waitFor(() => expect(rows()).toHaveLength(MAX_RETURN_PAGES));
    await seeMore(1);
    expect(asked()).toEqual(upTo(MAX_RETURN_PAGES + 1));
  });

  it('gives a filter typed letter by letter one page, and keeps its own count', async () => {
    const router = await open('/transactions');
    await seeMore(3);
    calls.length = 0;
    await act(async () => {
      for (const q of ['g', 'gy', 'gym']) {
        void router.navigate({ to: '/transactions', search: { q }, replace: true, resetScroll: false });
      }
    });
    await waitFor(() => expect(rows()).toEqual(['gym-1']));
    await quiet();
    expect(asked().filter((page) => !page.endsWith('-1'))).toEqual([]);

    await seeMore(1);
    await reload();
    await waitFor(() => expect(rows()).toEqual(upTo(2, 'gym')));
    await quiet();
    expect(asked()).toEqual(upTo(2, 'gym'));
  });

  it('gives each filter its own pages when Back returns to it after a reload', async () => {
    const router = await open('/transactions');
    await seeMore(3);
    await act(() => router.navigate({ to: '/transactions', search: { type: 'expense' } }));
    await waitFor(() => expect(rows()).toEqual(['expense-1']));
    await seeMore(1);

    const reloaded = await reload();
    await waitFor(() => expect(rows()).toEqual(upTo(2, 'expense')));
    calls.length = 0;
    act(() => reloaded.history.back());
    await waitFor(() => expect(rows()).toEqual(upTo(4)));
    await quiet();
    expect(asked()).toEqual(upTo(4));

    act(() => reloaded.history.forward());
    await waitFor(() => expect(rows()).toEqual(upTo(2, 'expense')));
  });

  it('has them on the way back from a page that was reloaded', async () => {
    const router = await open('/transactions');
    await seeMore(2);
    await act(() => router.navigate({ to: '/other' as '/transactions' }));
    await screen.findByText('elsewhere');
    const reloaded = await reload();
    act(() => reloaded.history.back());
    await waitFor(() => expect(rows()).toEqual(upTo(3)));
  });

  it('asks for nothing on the way back while the cache has them', async () => {
    const router = await open('/transactions');
    await seeMore(2);
    await act(() => router.navigate({ to: '/other' as '/transactions' }));
    await screen.findByText('elsewhere');
    calls.length = 0;
    act(() => router.history.back());
    await waitFor(() => expect(rows()).toEqual(upTo(3)));
    await quiet();
    expect(asked()).toEqual([]);
  });

  it.each(['not json', 'null', '7', '[]'])('opens with one page when the storage holds %s', async (value) => {
    await open('/transactions');
    await seeMore(1);
    window.dispatchEvent(new Event('pagehide'));
    cleanup();
    sessionStorage.setItem('dqfinance:loaded-pages', value);
    await load();
    await waitFor(() => expect(rows()).toEqual(['every-1']));
  });

  it('works with one page when the storage is blocked', async () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    await open('/transactions');
    await seeMore(1);
    await reload();
    await waitFor(() => expect(rows()).toEqual(['every-1']));
  });

  it('keeps a number and nothing of the rows or the filters', async () => {
    const router = await open('/transactions?q=gym');
    await seeMore(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(sessionStorage.getItem('dqfinance:loaded-pages')!)).toEqual({
      [router.state.location.state.__TSR_key!]: 2,
    });
  });
});
