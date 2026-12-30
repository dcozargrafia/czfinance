// First: it must replace `fetch` before the auth client loads.
import { json, noAnswer, serve, untilCut } from '#/test/fake-server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { authClient } from '#/features/auth/auth-client';
import { ConsentCard } from '#/features/auth/consent-card';
import { m } from '#/shared/i18n';
import { readDefaults } from '#/shared/read-defaults';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
}));

const AGENT = '/api/auth/oauth2/public-client';
const FULL_AGENT = '/api/auth/oauth2/get-client';
const CONSENT = '/api/auth/oauth2/consent';
const claude = json({ client_id: 'c1', client_name: 'Claude' });
const refused = json({ message: 'Unauthorized' }, 401);

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const allow = () => button(m.action_allow());
const deny = () => button(m.action_deny());
const titleFor = (client: string) => m.consent_title({ client, app: m.app_name() });

function show(routes: Parameters<typeof serve>[0]) {
  const asked = serve({ [FULL_AGENT]: [refused], ...routes });
  const client = new QueryClient({ defaultOptions: { queries: { ...readDefaults, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ConsentCard />
    </QueryClientProvider>,
  );
  return asked;
}

describe('the consent card', () => {
  beforeEach(() => {
    setLocale('es', { reload: false });
    window.history.replaceState(null, '', '/consent?client_id=c1&redirect_uri=https://claude.ai/cb&scope=finance:read');
  });
  afterEach(() => {
    cleanup();
  });

  it.each([
    ['Allow', allow],
    ['Deny', deny],
  ])('%s is released with the words of the app when nothing answers', async (_name, decision) => {
    show({ [AGENT]: [claude], [CONSENT]: [noAnswer, untilCut] });
    await screen.findByText(titleFor('Claude'));
    fireEvent.click(decision());
    expect((await screen.findByRole('alert')).textContent).toBe(m.error_network());
    expect(allow().disabled).toBe(false);
    expect(deny().disabled).toBe(false);

    // The next try starts clean.
    fireEvent.click(decision());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(decision().disabled).toBe(true);
  });

  it('keeps Allow off while it reads who asks', async () => {
    show({ [AGENT]: [untilCut] });
    expect(allow().disabled).toBe(true);
    expect(deny().disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['nothing answers', noAnswer, () => m.error_network(), 1],
    ['the server refuses', json({ message: 'client not found' }, 404), () => m.error_load(), 1],
    ['the server breaks', json(null, 500), () => m.error_load(), 2],
  ])('says it could not read the agent when %s, and a retry recovers', async (_name, failure, reason, sends) => {
    const asked = show({ [AGENT]: [...Array.from({ length: sends }, () => failure), claude] });
    expect((await screen.findByRole('alert')).textContent).toBe(reason());
    expect(asked.filter((path) => path === AGENT)).toHaveLength(sends);
    expect(screen.getByText(m.consent_unreadable_title())).toBeTruthy();
    expect(allow().disabled).toBe(true);
    expect(deny().disabled).toBe(false);

    fireEvent.click(button(m.action_retry()));
    await screen.findByText(titleFor('Claude'));
    expect(allow().disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes an agent with no name, and an address only the request gives, as read', async () => {
    show({ [AGENT]: [json({ client_id: 'c1' })], [FULL_AGENT]: [noAnswer] });
    await screen.findByText('https://claude.ai/cb');
    expect(screen.getByText(titleFor(m.consent_unknown_client()))).toBeTruthy();
    expect(allow().disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still turns a guest away', async () => {
    // The session store outlives a test, so this one stays last.
    authClient.hydrateSession({
      session: { id: 's', userId: 'g', expiresAt: new Date(Date.now() + 3_600_000) },
      user: { id: 'g', isAnonymous: true },
    } as Parameters<typeof authClient.hydrateSession>[0]);
    show({ [AGENT]: [claude] });
    await screen.findByText(m.consent_guest_title());
    expect(screen.queryByRole('button', { name: m.action_allow() })).toBeNull();
  });
});
