import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disablePush, enablePush, hasPushSubscription, usePushUpdates } from '#/features/settings/push-api';
import { useSignOut } from '#/features/settings/sign-out';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

// Two people share one browser: the browser holds one push subscription, the server remembers
// which account owns each endpoint and refuses an endpoint another account owns (409).
const session = vi.hoisted(() => ({ user: null as string | null, signOut: vi.fn() }));
vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { signOut: () => session.signOut() } }));

type Subscription = { endpoint: string; getKey(): ArrayBuffer; unsubscribe(): Promise<boolean> };

/** The browser's push manager: one subscription at most, and every new one gets a new endpoint. */
function fakeBrowser() {
  let issued = 0;
  const browser = { current: null as Subscription | null };
  const newSubscription = (): Subscription => {
    issued += 1;
    const subscription: Subscription = {
      endpoint: `https://push.example.com/${issued}`,
      getKey: () => new Uint8Array([1, 2, 3]).buffer,
      unsubscribe: async () => {
        if (browser.current === subscription) browser.current = null;
        return true;
      },
    };
    return subscription;
  };
  const pushManager = {
    getSubscription: async () => browser.current,
    subscribe: async () => (browser.current ??= newSubscription()),
  };
  const registration = { pushManager };
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'granted' });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async () => registration,
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
  return browser;
}

/** Who owns each endpoint on the server, with the save and delete rules of the push API. */
function fakeServer() {
  const owners = new Map<string, string>();
  const endpointOf = (args: unknown[]) => (args[0] as { json: { endpoint: string } }).json.endpoint;
  const ownedByOther = (args: unknown[]) => {
    const owner = owners.get(endpointOf(args));
    return owner !== undefined && owner !== session.user;
  };
  respond('vapid-public-key.$get', { publicKey: 'AQAB' });
  respond('push-subscriptions.$put', {}, (args) => {
    owners.set(endpointOf(args), session.user ?? '');
    return true;
  });
  fail('push-subscriptions.$put', 409, 'push_subscription_owned', 'owned', ownedByOther);
  respond('push-subscriptions.$delete', {}, (args) => {
    if (owners.get(endpointOf(args)) === session.user) owners.delete(endpointOf(args));
    return true;
  });
  /** The endpoints the server would push to for `user`. */
  return {
    /** What a new password does on the server. */
    dropAll: () => owners.clear(),
    endpointsOf: (user: string) => [...owners].filter(([, owner]) => owner === user).map(([endpoint]) => endpoint),
  };
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

function signOutWithTheButton() {
  const { result } = renderHook(() => useSignOut(), { wrapper });
  return act(() => result.current());
}

describe('one browser, two accounts, push notifications', () => {
  beforeEach(() => {
    resetApi();
    localStorage.clear();
    session.signOut.mockImplementation(async () => {
      session.user = null;
      return { data: { success: true }, error: null };
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('stops pushing to the browser the first account signed out of, and lets the next one subscribe', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');

    await signOutWithTheButton();
    session.user = 'grace';
    await enablePush('grace');

    expect(server.endpointsOf('ada')).toEqual([]);
    expect(server.endpointsOf('grace')).toEqual([browser.current?.endpoint]);
  });

  it('replaces a subscription the previous account left behind without the button', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');
    const adaEndpoint = browser.current?.endpoint;

    // Ada's session expired; Grace signs in and turns notifications on.
    session.user = 'grace';
    await enablePush('grace');

    // A new endpoint: Ada's row is never taken over, and goes at its next push (410).
    expect(browser.current?.endpoint).not.toBe(adaEndpoint);
    expect(server.endpointsOf('grace')).toEqual([browser.current?.endpoint]);
    expect(server.endpointsOf('ada')).toEqual([adaEndpoint]);
  });

  it('replaces it as well when the shell refreshes the subscription on load', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');

    session.user = 'grace';
    renderHook(() => usePushUpdates('grace', 'session-grace'), { wrapper });

    await waitFor(() => expect(server.endpointsOf('grace')).toEqual([browser.current?.endpoint]));
  });

  it('signs out even when the push subscription cannot be dropped', async () => {
    fakeBrowser();
    fakeServer();
    session.user = 'ada';
    await enablePush('ada');
    fail('push-subscriptions.$delete', 500, 'internal', 'offline');

    await signOutWithTheButton();

    expect(session.signOut).toHaveBeenCalledOnce();
  });
});

describe('a new password and the pushes of this browser', () => {
  const openShell = (initialSession: string) =>
    renderHook(({ sessionId }) => usePushUpdates('ada', sessionId), {
      wrapper,
      initialProps: { sessionId: initialSession },
    });
  const saves = () => calls.filter(({ path }) => path.endsWith('push-subscriptions.$put')).length;
  /** Long enough for a save that should not happen to have happened. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  beforeEach(() => {
    resetApi();
    localStorage.clear();
    session.user = 'ada';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('subscribes the device in use again as soon as its session changes, once', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    const shell = openShell('before');
    await waitFor(() => expect(saves()).toBe(1));
    await settle();

    server.dropAll();
    shell.rerender({ sessionId: 'after' });

    await waitFor(() => expect(server.endpointsOf('ada')).toEqual([browser.current?.endpoint]));
    await settle();
    expect(saves()).toBe(2);
  });

  it('recovers the pushes of a device that signs in again, and sends nothing while the session is the same', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    const first = openShell('before');
    await waitFor(() => expect(saves()).toBe(1));
    await settle();
    first.unmount();

    openShell('before').unmount();
    const reload = openShell('before');
    await settle();
    expect(saves()).toBe(1);
    reload.unmount();

    server.dropAll();
    openShell('signed-in-again');
    await waitFor(() => expect(server.endpointsOf('ada')).toEqual([browser.current?.endpoint]));
  });

  it('does not subscribe a device whose browser has not granted the permission', async () => {
    const browser = fakeBrowser();
    vi.stubGlobal('Notification', { permission: 'default' });
    fakeServer();
    const shell = openShell('before');
    shell.rerender({ sessionId: 'after' });
    await settle();

    expect(saves()).toBe(0);
    expect(browser.current).toBeNull();
  });
});

describe('notifications turned off in Settings', () => {
  const visit = (user: string, sessionId: string) => {
    session.user = user;
    return renderHook((props: { sessionId: string }) => usePushUpdates(user, props.sessionId), {
      wrapper,
      initialProps: { sessionId },
    });
  };
  /** Long enough for a subscription that should not happen to have happened. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  beforeEach(() => {
    resetApi();
    localStorage.clear();
    session.signOut.mockImplementation(async () => {
      session.user = null;
      return { data: { success: true }, error: null };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stay off after a reload, a new password and a new sign-in', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');
    await disablePush('ada');

    const shell = visit('ada', 'first');
    await settle();
    expect(browser.current).toBeNull();

    shell.rerender({ sessionId: 'new-password' });
    await settle();
    expect(browser.current).toBeNull();
    shell.unmount();

    await signOutWithTheButton();
    visit('ada', 'second');
    await settle();
    expect(browser.current).toBeNull();
    expect(server.endpointsOf('ada')).toEqual([]);
  });

  it('come back by themselves at the next sign-in when it was the sign-out that dropped them', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');
    await signOutWithTheButton();
    expect(browser.current).toBeNull();

    visit('ada', 'second');
    await waitFor(() => expect(server.endpointsOf('ada')).toHaveLength(1));
  });

  it('decide only for the account that turned them off', async () => {
    fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await enablePush('ada');
    await disablePush('ada');
    await signOutWithTheButton();

    const grace = visit('grace', 'grace');
    await waitFor(() => expect(server.endpointsOf('grace')).toHaveLength(1));
    grace.unmount();
    await signOutWithTheButton();

    visit('ada', 'second');
    await settle();
    expect(server.endpointsOf('ada')).toEqual([]);
  });

  it('drop a subscription another account left here when its session expired', async () => {
    const browser = fakeBrowser();
    fakeServer();
    session.user = 'ada';
    await disablePush('ada');
    session.user = 'grace';
    await enablePush('grace');

    session.user = 'ada';
    expect(await hasPushSubscription('ada')).toBe(false);
    visit('ada', 'second');
    await waitFor(() => expect(browser.current).toBeNull());
  });

  it('are remembered as on again once turned on in Settings', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    session.user = 'ada';
    await disablePush('ada');
    await enablePush('ada');
    expect(await hasPushSubscription('ada')).toBe(true);
    await signOutWithTheButton();

    visit('ada', 'second');
    await waitFor(() => expect(server.endpointsOf('ada')).toEqual([browser.current?.endpoint]));
  });

  it('can be turned on and off while the storage is blocked', async () => {
    const browser = fakeBrowser();
    const server = fakeServer();
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    session.user = 'ada';

    await enablePush('ada');
    expect(await hasPushSubscription('ada')).toBe(true);
    await disablePush('ada');
    expect(browser.current).toBeNull();
    expect(server.endpointsOf('ada')).toEqual([]);

    visit('ada', 'first');
    await waitFor(() => expect(server.endpointsOf('ada')).toHaveLength(1));
  });
});
