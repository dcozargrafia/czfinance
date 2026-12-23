import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSignOut } from '#/features/settings/sign-out';
import { appGate } from '#/features/settings/session-guard';
import { resetApi, respond } from '#/test/fake-api';

// Two people share one browser tab: the gate reads the session through the auth client, the
// settings through the API, and every screen reads the one query cache the router owns.
const { getSession, signOut } = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));
vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { getSession: () => getSession(), hydrateSession: () => {}, signOut: () => signOut() },
}));

const sessionOf = (id: string) => ({ data: { user: { id, isAnonymous: false } }, error: null });
const signedOut = { data: null, error: null };

// The router's own defaults: a fresh answer is reused for 30 seconds without asking the server.
const tabCache = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });

/** Enter the signed-in shell, as a navigation into it does; a redirect out is fine here. */
const enterShell = (queryClient: QueryClient) => appGate({ context: { queryClient } }).catch(() => {});

describe('switching accounts in one tab', () => {
  beforeEach(resetApi);
  afterEach(() => vi.clearAllMocks());

  it('shows nothing of the first account once another one signs in', async () => {
    const queryClient = tabCache();
    getSession.mockResolvedValue(sessionOf('ada'));
    respond('settings.$get', { settings: { primaryCurrency: 'EUR', owner: 'ada' } });
    await enterShell(queryClient);
    queryClient.setQueryData(['transactions'], [{ id: 'ada-rent', amountCents: 90_000 }]);

    // Ada signs out somewhere the button does not reach (her session expired), then Grace signs in.
    getSession.mockResolvedValue(signedOut);
    await enterShell(queryClient);
    getSession.mockResolvedValue(sessionOf('grace'));
    respond('settings.$get', { settings: { primaryCurrency: 'USD', owner: 'grace' } });
    await enterShell(queryClient);

    expect(queryClient.getQueryData(['settings'])).toEqual({ primaryCurrency: 'USD', owner: 'grace' });
    expect(queryClient.getQueryData(['transactions'])).toBeUndefined();
  });

  it('forgets the first account when the next one signs in straight away', async () => {
    const queryClient = tabCache();
    getSession.mockResolvedValue(sessionOf('ada'));
    respond('settings.$get', { settings: { primaryCurrency: 'EUR', owner: 'ada' } });
    await enterShell(queryClient);
    queryClient.setQueryData(['transactions'], [{ id: 'ada-rent', amountCents: 90_000 }]);

    // No signed-out visit in between: the gate only ever sees Ada, then Grace.
    getSession.mockResolvedValue(sessionOf('grace'));
    respond('settings.$get', { settings: { primaryCurrency: 'USD', owner: 'grace' } });
    await enterShell(queryClient);

    expect(queryClient.getQueryData(['settings'])).toEqual({ primaryCurrency: 'USD', owner: 'grace' });
    expect(queryClient.getQueryData(['transactions'])).toBeUndefined();
  });

  it('empties the cache when the sign-out button ends the session', async () => {
    const queryClient = tabCache();
    queryClient.setQueryData(['transactions'], [{ id: 'ada-rent', amountCents: 90_000 }]);
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSignOut(), { wrapper });

    await act(() => result.current());

    expect(signOut).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(['transactions'])).toBeUndefined();
  });
});
