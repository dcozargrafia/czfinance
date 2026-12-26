import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { m } from '#/shared/i18n';
import { AccountDataSection } from '#/features/settings/sections/account-data-section';
import { lastSourceStorageKey } from '#/shared/last-source';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

const session = vi.hoisted(() => ({
  data: { user: { id: 'u1', email: 'dani@example.com', isAnonymous: false } } as {
    user: { id: string; email: string; isAnonymous: boolean };
  },
}));

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('#/features/auth/auth-client', () => ({ authClient: { useSession: () => session } }));
// The flows under test are the export buttons and the delete form, so the panel opens inline.
vi.mock('@dqfinance/ui/dialog-panel', async () => {
  const { useState } = await import('react');
  return {
    DialogPanel: ({ trigger, children }: { trigger: ReactNode; children: (close: () => void) => ReactNode }) => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <span onClick={() => setOpen(true)}>{trigger}</span>
          {open && children(() => setOpen(false))}
        </>
      );
    },
  };
});
const router = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => router.navigate }));

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AccountDataSection />
    </QueryClientProvider>,
  );
  return client;
}

function openDeleteDialog() {
  fireEvent.click(screen.getByRole('button', { name: m.account_delete() }));
}

const passwordField = () => screen.getByLabelText(m.label_password()) as HTMLInputElement;
const emailField = () => screen.getByLabelText(m.account_delete_email_label()) as HTMLInputElement;
const submitButton = () => screen.getAllByRole('button', { name: m.account_delete() }).at(-1) as HTMLButtonElement;

const originalClick = HTMLAnchorElement.prototype.click;
const anchorClick = vi.fn();

beforeEach(() => {
  resetApi();
  router.navigate.mockClear();
  session.data = { user: { id: 'u1', email: 'dani@example.com', isAnonymous: false } };
  Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:test'), configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
  HTMLAnchorElement.prototype.click = anchorClick;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

afterAll(() => {
  HTMLAnchorElement.prototype.click = originalClick;
});

describe('AccountDataSection exports', () => {
  it('downloads the JSON and the CSV from their own endpoints', async () => {
    renderSection();

    fireEvent.click(screen.getByRole('button', { name: m.data_export_json() }));
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('user-data.export.$get'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: m.data_export_csv() }));
    await waitFor(() =>
      expect(calls.some((call) => call.path.endsWith('user-data.export.movements.csv.$get'))).toBe(true),
    );
    expect(calls.filter((call) => call.path.includes('user-data.export')).map((call) => call.path)).toEqual([
      'api.user-data.export.$get',
      'api.user-data.export.movements.csv.$get',
    ]);
    expect(anchorClick).toHaveBeenCalledTimes(2);
  });
});

describe('AccountDataSection delete', () => {
  it('keeps the destructive button disabled until the email matches and the password is filled', () => {
    renderSection();
    openDeleteDialog();

    expect(submitButton().disabled).toBe(true);
    fireEvent.change(passwordField(), { target: { value: 'secret' } });
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(emailField(), { target: { value: 'someone@example.com' } });
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(emailField(), { target: { value: '  DANI@Example.com ' } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.change(passwordField(), { target: { value: '' } });
    expect(submitButton().disabled).toBe(true);
  });

  it('shows a wrong password inline and keeps the dialog open', async () => {
    fail('user-data.delete.$post', 403, 'wrong_password', 'That password is not right');
    const client = renderSection();
    client.setQueryData(['settings'], { primaryCurrency: 'EUR' });
    openDeleteDialog();
    fireEvent.change(passwordField(), { target: { value: 'wrong' } });
    fireEvent.change(emailField(), { target: { value: 'dani@example.com' } });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(m.error_wrong_password()));
    const call = calls.find((entry) => entry.path.endsWith('user-data.delete.$post'));
    expect(call?.args[0]).toEqual({ json: { password: 'wrong', confirmation: 'dani@example.com' } });
    expect(emailField()).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(client.getQueryData(['settings'])).toEqual({ primaryCurrency: 'EUR' });
  });

  it('clears the cache and sends the user to sign-in once the account is gone', async () => {
    respond('user-data.delete.$post', { deleted: true });
    const client = renderSection();
    client.setQueryData(['settings'], { primaryCurrency: 'EUR' });
    openDeleteDialog();
    fireEvent.change(passwordField(), { target: { value: 'secret' } });
    fireEvent.change(emailField(), { target: { value: 'Dani@Example.com' } });
    fireEvent.click(submitButton());

    await waitFor(() => expect(router.navigate).toHaveBeenCalledWith({ to: '/sign-in', search: { deleted: '1' } }));
    expect(client.getQueryData(['settings'])).toBeUndefined();
    const call = calls.find((entry) => entry.path.endsWith('user-data.delete.$post'));
    expect(call?.args[0]).toEqual({ json: { password: 'secret', confirmation: 'Dani@Example.com' } });
  });

  it('shows a guest the export but never the delete or the start over', () => {
    session.data = { user: { id: 'g1', email: 'guest@local', isAnonymous: true } };
    renderSection();

    expect(screen.getByRole('button', { name: m.data_export_json() })).toBeTruthy();
    expect(screen.getByRole('button', { name: m.data_export_csv() })).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.account_delete() })).toBeNull();
    expect(screen.queryByRole('button', { name: m.start_over() })).toBeNull();
  });
});

describe('AccountDataSection start over', () => {
  function fillAndSubmit(password: string) {
    fireEvent.click(screen.getByRole('button', { name: m.start_over() }));
    fireEvent.change(passwordField(), { target: { value: password } });
    fireEvent.change(emailField(), { target: { value: 'dani@example.com' } });
    fireEvent.click(screen.getAllByRole('button', { name: m.start_over() }).at(-1)!);
  }

  it('empties the cache and opens onboarding, with nothing remembered of the old sources', async () => {
    respond('user-data.start-over.$post', { startedOver: true });
    localStorage.setItem(lastSourceStorageKey('u1', 'expense'), 'product:old');
    const client = renderSection();
    client.setQueryData(['settings'], { primaryCurrency: 'EUR' });
    // The gate reads the settings on the way: still cached, they would send the user back to the app.
    router.navigate.mockImplementation(() => expect(client.getQueryData(['settings'])).toBeUndefined());
    fillAndSubmit('secret');

    await waitFor(() => expect(router.navigate).toHaveBeenCalledWith({ to: '/onboarding' }));
    expect(localStorage.getItem(lastSourceStorageKey('u1', 'expense'))).toBeNull();
    const call = calls.find((entry) => entry.path.endsWith('user-data.start-over.$post'));
    expect(call?.args[0]).toEqual({ json: { password: 'secret', confirmation: 'dani@example.com' } });
  });

  it('shows a refusal inline and changes nothing', async () => {
    fail('user-data.start-over.$post', 429, 'rate_limited', 'Too many attempts');
    const client = renderSection();
    client.setQueryData(['settings'], { primaryCurrency: 'EUR' });
    fillAndSubmit('wrong');

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(m.error_rate_limited()));
    expect(router.navigate).not.toHaveBeenCalled();
    expect(client.getQueryData(['settings'])).toEqual({ primaryCurrency: 'EUR' });
  });
});
