import { QueryClient, QueryClientProvider, onlineManager, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { ApiError } from '#/shared/api';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { ListMore } from '#/shared/ui/list-more';
import { readDefaults } from '#/shared/read-defaults';
import { LoadError } from '#/shared/ui/load-error';

/** A read the test answers by hand, call by call. */
function manualRead() {
  const waiting: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const read = vi.fn(() => new Promise<string>((resolve, reject) => waiting.push({ resolve, reject })));
  const settle = async (end: (call: (typeof waiting)[number]) => void) => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    await act(async () => {
      end(waiting.shift()!);
      // The query tells its components in a later task.
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  };
  return {
    read,
    answer: (value: string) => settle((call) => call.resolve(value)),
    fail: (message: string) => settle((call) => call.reject(new ApiError('internal', message, 500))),
  };
}

let client: QueryClient;
const show = (page: ReactNode) => render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
const retryButton = () => screen.getByRole('button', { name: m.action_retry() });
const retrying = () => screen.getByRole('button', { name: m.action_retrying() });

let bills: ReturnType<typeof manualRead>;
let cards: ReturnType<typeof manualRead>;

function Block() {
  const first = useQuery({ queryKey: ['bills'], queryFn: bills.read });
  const second = useQuery({ queryKey: ['cards'], queryFn: cards.read });
  return (
    <section>
      <h2>To confirm</h2>
      <LoadError queries={[first, second]} />
      {(isLoading(first) || isLoading(second)) && <p>Loading</p>}
      <p>{first.data}</p>
      <p>{second.data}</p>
    </section>
  );
}

describe('the error of a section', () => {
  beforeEach(() => {
    setLocale('en', { reload: false });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    bills = manualRead();
    cards = manualRead();
  });
  afterEach(cleanup);

  it('asks again only for what failed, once, and says so meanwhile', async () => {
    show(<Block />);
    expect(screen.queryByRole('button')).toBeNull();
    await bills.fail('Bills are down');
    await cards.answer('Visa');
    expect(screen.getByRole('alert').textContent).toBe('Bills are down');

    fireEvent.click(retryButton());
    await waitFor(retrying);
    expect(retrying().getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe(m.action_retrying());
    // The words stay, and no skeleton takes the place of the button.
    expect(screen.getByRole('alert').textContent).toBe('Bills are down');
    expect(screen.queryByText('Loading')).toBeNull();
    fireEvent.click(retrying());
    expect(bills.read).toHaveBeenCalledTimes(2);
    expect(cards.read).toHaveBeenCalledTimes(1);

    await bills.answer('Rent');
    expect(screen.getByText('Rent')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the focus while it retries, and leaves it on the section that loaded', async () => {
    show(<Block />);
    await cards.answer('Visa');
    await bills.fail('Down');
    retryButton().focus();
    fireEvent.click(retryButton());
    await waitFor(retrying);
    expect(document.activeElement).toBe(retrying());

    const before = screen.getByRole('alert');
    await bills.fail('Down');
    expect(document.activeElement).toBe(retryButton());
    // The same words in a new node, so a screen reader says them again.
    expect(screen.getByRole('alert')).not.toBe(before);

    fireEvent.click(retryButton());
    await bills.answer('Rent');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'To confirm' })));
  });

  it('does not take the focus from another control', async () => {
    show(
      <>
        <input aria-label="Search" />
        <Block />
      </>,
    );
    await cards.answer('Visa');
    await bills.fail('Down');
    fireEvent.click(retryButton());
    screen.getByLabelText('Search').focus();
    await bills.answer('Rent');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });

  it('keeps the data on screen when a refresh fails', async () => {
    show(<Block />);
    await bills.answer('Rent');
    await cards.answer('Visa');
    void client.refetchQueries({ queryKey: ['bills'] });
    await bills.fail('Down');
    expect(screen.getByRole('alert').textContent).toBe('Down');
    expect(screen.getByText('Rent')).toBeTruthy();
  });

  it('fails offline instead of loading until the connection comes back', async () => {
    client = new QueryClient({ defaultOptions: { queries: { ...readDefaults, retry: false } } });
    onlineManager.setOnline(false);
    try {
      show(<Block />);
      await bills.fail('No connection');
      expect(screen.getByRole('alert').textContent).toBe('No connection');
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('asks a list only for the page that failed', async () => {
    const pages = vi.fn(async ({ pageParam }: { pageParam: number }) => {
      if (pageParam === 2 && pages.mock.calls.length === 2) throw new Error('Page 2 is down');
      return pageParam;
    });
    function List() {
      const query = useInfiniteQuery({
        queryKey: ['list'],
        queryFn: pages,
        initialPageParam: 1,
        getNextPageParam: (last) => (last < 2 ? last + 1 : null),
        select: (data) => data.pages,
      });
      return (
        <>
          {query.data?.map((page) => (
            <p key={page}>Row {page}</p>
          ))}
          {query.data && <ListMore query={query} shown={query.data.length} />}
        </>
      );
    }
    show(<List />);
    fireEvent.click(await screen.findByRole('button', { name: m.action_see_more() }));
    fireEvent.click(await screen.findByRole('button', { name: m.action_retry() }));
    expect(await screen.findByText('Row 2')).toBeTruthy();
    expect(screen.getByText('Row 1')).toBeTruthy();
    expect(pages.mock.calls.map(([{ pageParam }]) => pageParam)).toEqual([1, 2, 2]);
  });
});
