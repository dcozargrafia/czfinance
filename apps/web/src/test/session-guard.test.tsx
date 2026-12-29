import { QueryClient } from '@tanstack/react-query';
import { isRedirect } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appGate } from '#/features/settings/session-guard';
import { ApiError } from '#/shared/api';
import { resetApi } from '#/test/fake-api';

// The gate reads the session through the auth client and the settings through the API.
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { getSession: () => getSession(), hydrateSession: () => {} },
}));

/** What the gate threw, since both a redirect and a failure leave through `beforeLoad`. */
const gateOutcome = () =>
  appGate({ context: { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) } }).then(
    () => null,
    (thrown: unknown) => thrown,
  );

describe('the shell gate', () => {
  beforeEach(resetApi);
  afterEach(() => vi.clearAllMocks());

  it('shows a throttled session read as an error, not as a signed-out visitor', async () => {
    getSession.mockResolvedValue({
      data: null,
      error: { status: 429, statusText: 'Too Many Requests', message: 'Too many requests. Please try again later.' },
    });

    const thrown = await gateOutcome();
    expect(isRedirect(thrown)).toBe(false);
    expect(thrown).toBeInstanceOf(ApiError);
    expect((thrown as ApiError).status).toBe(429);
  });

  it('shows a server error on the session read as an error, not as a signed-out visitor', async () => {
    getSession.mockResolvedValue({
      data: null,
      error: { status: 503, statusText: 'Service Unavailable', message: '' },
    });

    const thrown = await gateOutcome();
    expect(isRedirect(thrown)).toBe(false);
    expect(thrown).toBeInstanceOf(ApiError);
    expect((thrown as ApiError).status).toBe(503);
  });

  it("never shows the browser's own words when the session check gets no answer", async () => {
    getSession.mockRejectedValue(new DOMException('signal is aborted without reason', 'AbortError'));
    const thrown = await gateOutcome();
    expect(thrown).toBeInstanceOf(ApiError);
    expect((thrown as ApiError).code).toBe('network');
  });

  it('sends a visitor with no session to sign-in', async () => {
    getSession.mockResolvedValue({ data: null, error: null });

    const thrown = await gateOutcome();
    expect(isRedirect(thrown)).toBe(true);
    expect((thrown as unknown as { options: { to: string } }).options.to).toBe('/sign-in');
  });

  it('still sends an explicitly unauthorized session to sign-in', async () => {
    getSession.mockResolvedValue({ data: null, error: { status: 401, statusText: 'Unauthorized' } });

    const thrown = await gateOutcome();
    expect(isRedirect(thrown)).toBe(true);
    expect((thrown as unknown as { options: { to: string } }).options.to).toBe('/sign-in');
  });
});
