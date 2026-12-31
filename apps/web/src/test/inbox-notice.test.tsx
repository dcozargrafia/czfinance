import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { Route } from '#/routes/_app/transactions';
import { m } from '#/shared/i18n';
import { fail, resetApi, respond } from '#/test/fake-api';
import { idleRouter } from '#/test/idle-router';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
// The route is what joins the page and the notice, so the test renders the route's own component.
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
  useRouter: () => idleRouter,
}));

const COUNT = 'bank-sync.inbox.count.$get';

function open() {
  const Page = Route.options.component as ComponentType;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  return client;
}

const links = () => screen.getAllByRole('link').map((link) => link.getAttribute('href'));

describe('the inbox notice on Movements', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    respond('accounts.$get', { banks: [], cashWallets: [] });
    respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
    respond('transactions.page.$get', { items: [], nextCursor: null });
    respond('categories.$get', []);
  });
  afterEach(cleanup);

  it('says how many movements wait and leads to the inbox', async () => {
    respond(COUNT, { pending: 3 });
    open();
    const link = await screen.findByRole('link', { name: m.inbox_count({ count: 3 }) });
    expect(link.getAttribute('href')).toBe('/inbox');
  });

  it('shows nothing while the count loads, or with none waiting', async () => {
    respond(COUNT, { pending: 0 });
    const client = open();
    expect(links()).not.toContain('/inbox');
    await waitFor(() => expect(client.getQueryData(['bank-sync', 'inbox-count'])).toEqual({ pending: 0 }));
    expect(links()).not.toContain('/inbox');
  });

  it('shows nothing, not even an error, when the count fails', async () => {
    fail(COUNT, 500, 'internal', 'The count failed');
    const client = open();
    await waitFor(() => expect(client.getQueryState(['bank-sync', 'inbox-count'])?.status).toBe('error'));
    expect(links()).not.toContain('/inbox');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
