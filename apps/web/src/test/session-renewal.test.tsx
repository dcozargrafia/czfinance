import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, serve } from '#/test/fake-server';
import { authClient } from '#/features/auth/auth-client';

const GET_SESSION = '/api/auth/get-session';

/** The shell reads the session this way for as long as it is open. */
function Shell() {
  return <p>{authClient.useSession().data?.user.name}</p>;
}

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('the session of an app left open', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // Only this request renews the session: data requests read it without renewing it (#251).
  it('is asked for again on coming back to the foreground, with no navigation', async () => {
    const asked = serve({
      [GET_SESSION]: [json({ session: { id: 's', userId: 'u1' }, user: { id: 'u1', name: 'Ada' } })],
    });
    render(<Shell />);
    await screen.findByText('Ada');
    expect(asked).toEqual([GET_SESSION]);

    setVisibility('hidden');
    expect(asked).toEqual([GET_SESSION]);
    setVisibility('visible');
    await waitFor(() => expect(asked).toEqual([GET_SESSION, GET_SESSION]));
  });
});
