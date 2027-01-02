import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { m } from '#/shared/i18n';
import { ApiError } from '#/shared/api';
import { PushSection } from '#/features/settings/push-section';

const pushApi = vi.hoisted(() => ({
  pushSupported: vi.fn(),
  hasPushSubscription: vi.fn(),
  onPushSubscribed: vi.fn(),
  pushServerConfigured: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));

vi.mock('#/features/settings/push-api', () => pushApi);
vi.mock('#/features/settings/settings-api', () => ({
  useSettings: () => ({ data: { reminderLeadDays: 2 } }),
  useUpdateSettings: () => ({ mutate: vi.fn(), error: undefined }),
}));

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <PushSection userId="ada" />
    </QueryClientProvider>,
  );
}

function setUserAgent(userAgent: string) {
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
}

beforeEach(() => {
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn() });
  pushApi.pushSupported.mockReturnValue(true);
  pushApi.hasPushSubscription.mockResolvedValue(false);
  pushApi.onPushSubscribed.mockReturnValue(() => {});
  pushApi.pushServerConfigured.mockResolvedValue(true);
  pushApi.enablePush.mockResolvedValue(undefined);
  pushApi.disablePush.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PushSection states', () => {
  it('shows the Home Screen instructions on an iPhone Safari tab instead of "cannot"', async () => {
    setUserAgent(IPHONE);
    pushApi.pushSupported.mockReturnValue(false);
    renderSection();
    expect(await screen.findByText(m.push_install_title())).toBeTruthy();
    expect(screen.getByText(m.push_install_body())).toBeTruthy();
    expect(screen.queryByText(m.push_unsupported())).toBeNull();
  });

  it('says the server is not configured when its VAPID keys are missing', async () => {
    pushApi.pushServerConfigured.mockResolvedValue(false);
    renderSection();
    expect(await screen.findByText(m.error_push_not_configured())).toBeTruthy();
    expect(screen.getByText(m.push_server_hint())).toBeTruthy();
    expect(screen.queryByText(m.push_enable())).toBeNull();
  });

  it('offers Enable when the server is ready and reports a 503 as a server problem after clicking', async () => {
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn().mockResolvedValue('granted') });
    pushApi.enablePush.mockRejectedValue(new ApiError('push_not_configured', 'not configured', 503));
    renderSection();
    const button = await screen.findByRole('button', { name: m.push_enable() });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText(m.push_server_hint())).toBeTruthy());
  });

  it('offers to turn them off once the shell subscribes the browser after the section looked (#255)', async () => {
    let tell = () => {};
    pushApi.onPushSubscribed.mockImplementation((listener: () => void) => {
      tell = listener;
      return () => {};
    });
    renderSection();
    await screen.findByRole('button', { name: m.push_enable() });
    pushApi.hasPushSubscription.mockResolvedValue(true);
    act(() => tell());
    expect(await screen.findByRole('button', { name: m.push_disable() })).toBeTruthy();
  });
});
