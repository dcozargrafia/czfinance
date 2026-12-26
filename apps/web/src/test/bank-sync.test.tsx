import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BankSyncSection } from '#/features/settings/bank-sync-section';
import { formatDay, isoToDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The section links to /accounts; a link here is a navigation, not the subject of the test.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
// Radix dialogs need a browser; the flow under test is the form, so render it inline.
vi.mock('@dqfinance/ui/alert-dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    AlertDialog: Pass,
    AlertDialogTrigger: Pass,
    AlertDialogContent: Pass,
    AlertDialogHeader: Pass,
    AlertDialogFooter: Pass,
    AlertDialogTitle: Pass,
    AlertDialogDescription: Pass,
    AlertDialogCancel: Pass,
    AlertDialogAction: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
  };
});

const PEM = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----\n';

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BankSyncSection />
    </QueryClientProvider>,
  );
  return client;
}

function submit() {
  fireEvent.submit(screen.getByLabelText(m.bank_sync_app_id()).closest('form')!);
}

describe('bank sync settings', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('says bank sync is off when the instance has no secret, and offers no form', async () => {
    respond('bank-sync.credentials.$get', { enabled: false, configured: false, appId: null });
    renderSection();

    expect(await screen.findByText(m.bank_sync_disabled())).toBeTruthy();
    expect(screen.queryByLabelText(m.bank_sync_app_id())).toBeNull();
    expect(screen.queryByLabelText(m.bank_sync_private_key())).toBeNull();
  });

  it('sends the application id and the .pem file read in the browser', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: false, appId: null });
    renderSection();

    const file = new File([PEM], 'key.pem', { type: 'application/x-pem-file' });
    await userEvent.upload(await screen.findByLabelText(m.bank_sync_private_key()), file);
    await userEvent.type(screen.getByLabelText(m.bank_sync_app_id()), 'app-123');
    submit();

    await waitFor(() => expect(calls.some((call) => call.path.endsWith('bank-sync.credentials.$put'))).toBe(true));
    const call = calls.find((entry) => entry.path.endsWith('bank-sync.credentials.$put'));
    expect(call?.args[0]).toEqual({ json: { appId: 'app-123', privateKey: PEM } });
  });

  it('says why deleting the key failed instead of failing silently (T1 advisory)', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: true, appId: 'app-123' });
    fail('bank-sync.credentials.$delete', 500, 'internal', 'The server failed');
    renderSection();

    const deletes = await screen.findAllByRole('button', { name: m.action_delete() });
    fireEvent.click(deletes.at(-1)!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('The server failed')).toBeTruthy();
  });

  it('shows only the application id once configured, and deletes the credential', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: true, appId: 'app-123' });
    respond('bank-sync.credentials.$delete', {
      enabled: true,
      configured: false,
      appId: null,
      revoked: true,
      validUntil: null,
    });
    renderSection();

    expect(await screen.findByText(m.bank_sync_configured({ appId: 'app-123' }))).toBeTruthy();
    expect(screen.queryByLabelText(m.bank_sync_private_key())).toBeNull();

    const deletes = screen.getAllByRole('button', { name: m.action_delete() });
    fireEvent.click(deletes.at(-1)!);

    await waitFor(() => expect(calls.some((call) => call.path.endsWith('bank-sync.credentials.$delete'))).toBe(true));
  });

  it('warns with the expiry when a bank consent could not be revoked (S2)', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: true, appId: 'app-123' });
    respond('bank-sync.credentials.$delete', {
      enabled: true,
      configured: false,
      appId: null,
      revoked: false,
      validUntil: '2027-06-01T10:00:00.000Z',
    });
    renderSection();

    const deletes = await screen.findAllByRole('button', { name: m.action_delete() });
    fireEvent.click(deletes.at(-1)!);

    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toBe(
      m.bank_sync_deleted_unrevoked({ date: formatDay(isoToDay('2027-06-01T10:00:00.000Z')) }),
    );
    // Both catalogs carry the warning, and each says the consent is still live at the bank.
    expect(m.bank_sync_deleted_unrevoked({ date: '1 jun 2027' }, { locale: 'es' })).toContain('1 jun 2027');
    expect(m.bank_sync_deleted_unrevoked({ date: '1 jun 2027' }, { locale: 'es' })).not.toBe(
      m.bank_sync_deleted_unrevoked({ date: '1 jun 2027' }),
    );
  });

  it('warns even when an unrevoked consent has no recorded expiry (S2)', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: true, appId: 'app-123' });
    respond('bank-sync.credentials.$delete', {
      enabled: true,
      configured: false,
      appId: null,
      revoked: false,
      validUntil: null,
    });
    renderSection();

    const deletes = await screen.findAllByRole('button', { name: m.action_delete() });
    fireEvent.click(deletes.at(-1)!);

    // No date to show, and still no success: the consent may be live at the bank.
    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toBe(m.bank_sync_deleted_unrevoked_undated());
  });

  it('keeps the warning after the form replaces the configured view (S2)', async () => {
    respond('bank-sync.credentials.$get', { enabled: true, configured: true, appId: 'app-123' });
    respond('bank-sync.credentials.$delete', {
      enabled: true,
      configured: false,
      appId: null,
      revoked: false,
      validUntil: '2027-06-01T10:00:00.000Z',
    });
    renderSection();
    // The refetch after the delete now reports no credentials, which swaps the configured view for the form.
    respond('bank-sync.credentials.$get', { enabled: true, configured: false, appId: null });

    const deletes = await screen.findAllByRole('button', { name: m.action_delete() });
    fireEvent.click(deletes.at(-1)!);

    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toContain(
      m.bank_sync_deleted_unrevoked({ date: formatDay(isoToDay('2027-06-01T10:00:00.000Z')) }),
    );
    // And it is still there once the form has replaced the view it was reported from.
    await waitFor(() => expect(screen.queryByRole('button', { name: m.action_delete() })).toBeNull());
    expect(screen.getByRole('alert').textContent).toContain(
      m.bank_sync_deleted_unrevoked({ date: formatDay(isoToDay('2027-06-01T10:00:00.000Z')) }),
    );
  });
});
