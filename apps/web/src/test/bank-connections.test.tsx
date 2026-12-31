import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDay, isoToDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { BankConnectionsSection } from '#/features/accounts/bank-connections-section';
import { toast } from 'sonner';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// The flows under test are the list, the mapping and the removal, so the panel opens inline.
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
// A link is a navigation, not the subject of these tests; the notice's replace is.
const router = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => router.navigate,
}));

const PRODUCTS = {
  banks: [
    {
      id: 'bank-1',
      name: 'My bank',
      accounts: [
        {
          id: 'account-1',
          name: 'Checking',
          last4: '9999',
          products: [
            {
              id: 'product-eur',
              type: 'savings',
              name: 'Hucha',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              pockets: [],
              cards: [],
            },
            {
              id: 'product-cop',
              type: 'checking',
              name: 'Corriente',
              currency: 'COP',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              pockets: [],
              cards: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

/** A connection as the API answers it: only what the section reads. */
type ConnectionFixture = {
  id: string;
  aspspName: string;
  aspspCountry: string;
  status: 'pending' | 'active' | 'expired' | 'failed';
  validUntil: string | null;
  links: {
    id: string;
    displayName: string | null;
    ibanLast4: string | null;
    currency: string;
    productId: string | null;
  }[];
};

const CONNECTIONS: ConnectionFixture[] = [
  {
    id: 'connection-1',
    aspspName: 'Banco Santander',
    aspspCountry: 'ES',
    status: 'active',
    validUntil: '2027-06-01T10:00:00.000Z',
    links: [
      { id: 'link-unmapped', displayName: 'Ana García', ibanLast4: '1332', currency: 'EUR', productId: null },
      { id: 'link-mapped', displayName: 'Ana García', ibanLast4: '5766', currency: 'EUR', productId: 'product-eur' },
    ],
  },
];

/** The same connection with an account in a currency no product holds, and one that never finished. */
const CONNECTIONS_EXTRA: ConnectionFixture[] = [
  {
    ...CONNECTIONS[0]!,
    links: [
      ...CONNECTIONS[0]!.links,
      { id: 'link-usd', displayName: 'Dólares', ibanLast4: '7777', currency: 'USD', productId: null },
    ],
  },
  {
    id: 'connection-failed',
    aspspName: 'Openbank',
    aspspCountry: 'ES',
    status: 'failed',
    validUntil: null,
    links: [],
  },
  {
    id: 'connection-expired',
    aspspName: 'Bankinter',
    aspspCountry: 'ES',
    status: 'expired',
    validUntil: '2026-12-01T10:00:00.000Z',
    links: [],
  },
];

function renderSection(
  result?: 'connected' | 'error',
  configured = true,
  connections: ConnectionFixture[] = CONNECTIONS,
) {
  respond('bank-sync.credentials.$get', { enabled: true, configured, appId: configured ? 'app-1' : null });
  respond('accounts.$get', PRODUCTS);
  respond('settings.$get', { settings: { country: 'ES' } });
  respond('bank-sync.connections.$get', connections);
  respond('bank-sync.aspsps.$get', [
    { name: 'Banco Santander', country: 'ES', logo: null, maxConsentDays: 180 },
    { name: 'Openbank', country: 'ES', logo: null, maxConsentDays: 180 },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BankConnectionsSection result={result} />
    </QueryClientProvider>,
  );
  return client;
}

describe('bank connections', () => {
  beforeEach(() => {
    resetApi();
    router.navigate.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists each connection with its accounts and says which ones are mapped', async () => {
    renderSection();

    expect(await screen.findByText('Banco Santander')).toBeTruthy();
    // The product it is mapped to arrives with the accounts tree: wait for it, then read the row.
    expect(await screen.findByText('Hucha')).toBeTruthy();
    expect(screen.getByText(m.bank_connections_status_active())).toBeTruthy();
    expect(screen.getByText('•••• 1332')).toBeTruthy();
    expect(screen.getByText('•••• 5766')).toBeTruthy();
    expect(screen.getByText(m.bank_connections_not_synced())).toBeTruthy();
  });

  it('maps an unmapped account to a product of its own currency', async () => {
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_pick_product() }));
    // The COP product is not a candidate for a EUR account.
    expect(screen.queryByText('Corriente')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hucha/ }));

    await waitFor(() => expect(calls.some((call) => call.path.endsWith('bank-sync.links.:id.$patch'))).toBe(true));
    const call = calls.find((entry) => entry.path.endsWith('bank-sync.links.:id.$patch'));
    expect(call?.args[0]).toEqual({ param: { id: 'link-unmapped' }, json: { productId: 'product-eur' } });
  });

  it('says a first sync did not finish, without undoing the mapping (S5)', async () => {
    renderSection();
    respond('bank-sync.links.:id.$patch', { id: 'link-unmapped', productId: 'product-eur', firstSync: 'failed' });

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_pick_product() }));
    fireEvent.click(screen.getByRole('button', { name: /Hucha/ }));

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith(m.bank_connections_first_sync_failed()));
    expect(vi.mocked(toast.success)).not.toHaveBeenCalledWith(m.bank_connections_mapped());
  });

  it('removes a connection once the user confirms', async () => {
    renderSection();
    respond('bank-sync.connections.:id.$delete', { id: 'connection-1', revoked: true });

    // The confirm sits after the trigger; the mocked dialog renders both.
    const remove = await screen.findAllByRole('button', { name: m.bank_connections_remove() });
    fireEvent.click(remove.at(-1)!);

    await waitFor(() =>
      expect(calls.some((call) => call.path.endsWith('bank-sync.connections.:id.$delete'))).toBe(true),
    );
    const call = calls.find((entry) => entry.path.endsWith('bank-sync.connections.:id.$delete'));
    expect(call?.args[0]).toEqual({ param: { id: 'connection-1' } });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.bank_connections_removed()));
  });

  it('says the consent stayed when the bank revoke did not happen, with its expiry (R4)', async () => {
    renderSection();
    respond('bank-sync.connections.:id.$delete', { id: 'connection-1', revoked: false });

    const remove = await screen.findAllByRole('button', { name: m.bank_connections_remove() });
    fireEvent.click(remove.at(-1)!);

    const date = formatDay(isoToDay(CONNECTIONS[0]!.validUntil!));
    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(m.bank_connections_removed_unrevoked({ date })),
    );
  });

  it('says so when the connection cannot be removed', async () => {
    renderSection();
    fail('bank-sync.connections.:id.$delete', 404, 'bank_connection_not_found', 'That bank connection does not exist');

    const remove = await screen.findAllByRole('button', { name: m.bank_connections_remove() });
    fireEvent.click(remove.at(-1)!);

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith('That bank connection does not exist'));
  });

  it('sends the user to Settings when no application is configured', async () => {
    renderSection(undefined, false);

    expect(await screen.findByText(m.bank_connections_no_credentials())).toBeTruthy();
    // Its own label, not the one Settings uses to come the other way.
    expect(screen.getByRole('link', { name: m.bank_connections_setup() })).toBeTruthy();
    expect(screen.queryByRole('link', { name: m.bank_sync_manage() })).toBeNull();
    expect(screen.queryByRole('button', { name: m.bank_connections_connect() })).toBeNull();
  });

  it('says why an account has no product in its currency, beside the disabled trigger', async () => {
    renderSection(undefined, true, CONNECTIONS_EXTRA);

    const row = (await screen.findByText('•••• 7777')).closest('li')!;
    expect(within(row).getByText(m.bank_connections_no_product({ currency: 'USD' }))).toBeTruthy();
    const trigger = within(row).getByRole('button', { name: m.bank_connections_pick_product() });
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
  });

  it('marks the product an account is already mapped to in the sheet', async () => {
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: m.action_edit() }));
    expect(screen.getByRole('button', { name: /Hucha/ }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: m.bank_connections_unmap() }).getAttribute('aria-current')).toBeNull();
  });

  it('marks an account with no product as not synced in the sheet', async () => {
    renderSection();

    // The products arrive with the accounts tree, and the trigger is dead until they are there.
    await screen.findByText('Hucha');
    fireEvent.click((await screen.findAllByRole('button', { name: m.bank_connections_pick_product() }))[0]!);
    const unmap = screen.getByRole('button', { name: m.bank_connections_unmap() });
    expect(unmap.getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: /Hucha/ }).getAttribute('aria-current')).toBeNull();
  });

  it('syncs a mapped account on demand, and only a mapped one offers it (S1)', async () => {
    renderSection();
    respond('bank-sync.links.:id.sync.$post', { id: 'link-mapped', firstSync: 'done', movements: 3, unconfirmed: 0 });

    const sync = await screen.findByRole('button', { name: m.bank_connections_sync_now() });
    fireEvent.click(sync);

    await waitFor(() => expect(calls.some((call) => call.path.endsWith('bank-sync.links.:id.sync.$post'))).toBe(true));
    const call = calls.find((entry) => entry.path.endsWith('bank-sync.links.:id.sync.$post'));
    expect(call?.args[0]).toEqual({ param: { id: 'link-mapped' } });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.bank_connections_synced()));
    // An account with no product is never fetched, so it has nothing to sync.
    expect(screen.getAllByRole('button', { name: m.bank_connections_sync_now() })).toHaveLength(1);
  });

  it('says a sync brought nothing new (S1)', async () => {
    renderSection();
    respond('bank-sync.links.:id.sync.$post', { id: 'link-mapped', firstSync: 'done', movements: 0, unconfirmed: 0 });

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_sync_now() }));

    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.bank_connections_synced_none()));
  });

  it('says a booked movement the bank has not confirmed yet will come in a later sync (#113)', async () => {
    renderSection();
    respond('bank-sync.links.:id.sync.$post', { id: 'link-mapped', firstSync: 'done', movements: 0, unconfirmed: 1 });

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_sync_now() }));

    await waitFor(() =>
      expect(vi.mocked(toast.info)).toHaveBeenCalledWith(m.bank_connections_synced_unconfirmed({ count: 1 })),
    );
  });

  it('says a sync that found no live consent did not happen, instead of nothing new (#113)', async () => {
    renderSection();
    respond('bank-sync.links.:id.sync.$post', { id: 'link-mapped', firstSync: 'failed', movements: 0, unconfirmed: 0 });

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_sync_now() }));

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith(m.bank_connections_sync_failed()));
    expect(vi.mocked(toast.success)).not.toHaveBeenCalledWith(m.bank_connections_synced_none());
  });

  it('says why a sync did not happen, in the words the API already translated (S3)', async () => {
    renderSection();
    const message = 'Your bank allows a few syncs a day. Wait a few hours before trying again.';
    fail('bank-sync.links.:id.sync.$post', 429, 'bank_rate_limited', message);

    fireEvent.click(await screen.findByRole('button', { name: m.bank_connections_sync_now() }));

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith(message));
  });

  it('tells how the authorization ended and takes the query away (D8)', async () => {
    renderSection('connected');

    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.bank_connections_connected()));
    expect(router.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ to: '/accounts', replace: true, resetScroll: false }),
    );
  });

  it('reports a failed authorization as an error toast (D8)', async () => {
    renderSection('error');

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith(m.bank_connections_error()));
  });

  it('tells a consent that never finished from one that ran out (D9)', async () => {
    renderSection(undefined, true, CONNECTIONS_EXTRA);

    expect(await screen.findByText(m.bank_connections_status_failed())).toBeTruthy();
    expect(screen.getByText(m.bank_connections_did_not_finish())).toBeTruthy();
    expect(screen.getByText(m.bank_connections_status_active())).toBeTruthy();
    expect(screen.getByText(m.bank_connections_status_expired())).toBeTruthy();
    // The no-accounts line belongs to a consent that came back empty, not to one that never came back.
    expect(screen.queryByText(m.bank_connections_no_accounts())).toBeNull();
    // An expiry date only says something while the consent can still be used.
    expect(screen.getAllByText(/Expires on/)).toHaveLength(1);
  });
});
