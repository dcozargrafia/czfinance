// First: it must replace `fetch` before the auth client loads.
import { json, languagesAsked, serve } from '#/test/fake-server';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { authClient } from '#/features/auth/auth-client';

const email = 'ana@example.com';
const password = 'password1234';

/** Every call the app makes through the auth client. */
const calls: [string, () => Promise<unknown>][] = [
  ['signIn.email', () => authClient.signIn.email({ email, password })],
  ['signIn.anonymous', () => authClient.signIn.anonymous()],
  ['signUp.email', () => authClient.signUp.email({ name: 'Ana', email, password })],
  ['signOut', () => authClient.signOut()],
  ['getSession', () => authClient.getSession()],
  ['requestPasswordReset', () => authClient.requestPasswordReset({ email })],
  ['resetPassword', () => authClient.resetPassword({ newPassword: password, token: 't' })],
  ['changePassword', () => authClient.changePassword({ currentPassword: password, newPassword: password })],
  ['admin.listUsers', () => authClient.admin.listUsers({ query: {} })],
  ['admin.setRole', () => authClient.admin.setRole({ userId: 'u', role: 'user' })],
  ['admin.banUser', () => authClient.admin.banUser({ userId: 'u' })],
  ['admin.unbanUser', () => authClient.admin.unbanUser({ userId: 'u' })],
  ['oauth2.publicClient', () => authClient.oauth2.publicClient({ query: { client_id: 'c' } })],
  ['oauth2.getClient', () => authClient.oauth2.getClient({ query: { client_id: 'c' } })],
  ['oauth2.consent', () => authClient.oauth2.consent({ accept: true })],
];

describe('the language of the auth client', () => {
  afterEach(() => {
    cleanup();
  });

  // First: a sign-in makes the session be read again, and the calls below sign in.
  it('useSession asks in it too, with a single request', async () => {
    const asked = serve({
      '/api/auth/get-session': [json({ session: { id: 's', userId: 'u1' }, user: { id: 'u1', name: 'Ada' } })],
    });
    setLocale('es', { reload: false });
    const Shell = () => <p>{authClient.useSession().data?.user.name}</p>;
    render(<Shell />);
    await screen.findByText('Ada');
    expect(asked).toEqual(['/api/auth/get-session']);
    expect(languagesAsked()).toEqual(['es']);
  });

  it.each(calls)('%s asks in the language the app has at that moment', async (_name, call) => {
    serve({});
    setLocale('es', { reload: false });
    await call();
    setLocale('en', { reload: false });
    await call();
    expect(languagesAsked()).toEqual(['es', 'en']);
  });
});
