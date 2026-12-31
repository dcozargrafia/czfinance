// First: it must replace `fetch` before the auth client loads.
import { json, noAnswer, serve, untilCut } from '#/test/fake-server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { DemoButton } from '#/features/demo/demo-button';
import { m } from '#/shared/i18n';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const SIGN_IN = '/api/auth/sign-in/anonymous';
const SEED = '/api/demo';
const guest = json({ token: 't', user: { id: 'g', isAnonymous: true } });
const alreadyGuest = json(
  {
    code: 'ANONYMOUS_USERS_CANNOT_SIGN_IN_AGAIN_ANONYMOUSLY',
    message: 'Anonymous users cannot sign in again anonymously',
  },
  400,
);

const button = () => screen.getByRole<HTMLButtonElement>('button', { name: m.landing_cta_demo() });
const press = () => fireEvent.click(button());
const errorShown = async () => (await screen.findByRole('alert')).textContent;

describe('the demo button', () => {
  beforeEach(() => {
    setLocale('es', { reload: false });
    navigate.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const show = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DemoButton />
      </QueryClientProvider>,
    );

  it('is released with the words of the app when the sign-in gets no answer', async () => {
    const asked = serve({ [SIGN_IN]: [noAnswer] });
    show();
    press();
    expect(await errorShown()).toBe(m.error_network());
    expect(button().disabled).toBe(false);
    expect(asked).not.toContain(SEED);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('goes on as the guest a first try already made', async () => {
    const asked = serve({ [SIGN_IN]: [noAnswer, alreadyGuest], [SEED]: [json({ seeded: true }, 201)] });
    show();
    press();
    await errorShown();
    press();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/overview' }));
    expect(asked).toContain(SEED);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stops at any other refusal', async () => {
    const asked = serve({ [SIGN_IN]: [json({ code: 'DEMO_DISABLED', message: 'La demo no está activa' }, 403)] });
    show();
    press();
    expect(await errorShown()).toBe('La demo no está activa');
    expect(asked).not.toContain(SEED);
  });

  it('says in the words of the app that there were too many tries', async () => {
    serve({ [SIGN_IN]: [json({ message: 'Too many requests. Please try again later.' }, 429)] });
    show();
    press();
    expect(await errorShown()).toBe('Demasiados intentos. Inténtalo de nuevo más tarde.');
    expect(button().disabled).toBe(false);
  });

  it('is released when the demo data gets no answer, and the second try enters', async () => {
    // The test's own clock: `AbortSignal.timeout` does not follow fake timers.
    const limits: { ms: number; expire: () => void }[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      limits.push({ ms, expire: () => controller.abort(new DOMException('signal timed out', 'TimeoutError')) });
      return controller.signal;
    });
    const asked = serve({ [SIGN_IN]: [guest, alreadyGuest], [SEED]: [untilCut, json({ seeded: false }, 201)] });

    show();
    press();
    await waitFor(() => expect(asked).toContain(SEED));
    expect(limits.map(({ ms }) => ms)).toEqual([15_000]);
    limits[0]!.expire();
    expect(await errorShown()).toBe(m.error_network());
    expect(button().disabled).toBe(false);

    press();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/overview' }));
  });
});
