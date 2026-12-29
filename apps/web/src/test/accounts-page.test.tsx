import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { m } from '#/shared/i18n';
import { resetApi, respond } from '#/test/fake-api';
import { AccountsPage } from '#/features/balances/accounts-page';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The connections section has its own suite; this one reads the badges it feeds.
vi.mock('#/features/accounts/bank-connections-section', () => ({ BankConnectionsSection: () => null }));
// Menus and panels are not the subject: inline them so the product rows are reachable.
vi.mock('@dqfinance/ui/dropdown-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return { DropdownMenu: Pass, DropdownMenuTrigger: Pass, DropdownMenuContent: Pass, DropdownMenuItem: Pass };
});
vi.mock('@dqfinance/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearch: () => ({}),
}));

const productOf = (id: string, name: string) => ({
  id,
  type: 'savings',
  name,
  currency: 'EUR',
  annualRateBps: null,
  parentProductId: null,
  yieldPayout: null,
  pockets: [],
  cards: [],
});

const TREE = {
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
            productOf('product-synced', 'Hucha sincronizada'),
            productOf('product-pending', 'Hucha pendiente'),
            productOf('product-unmapped', 'Hucha suelta'),
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

/** The connections as the API answers them: one account that synced, one that never did, one unmapped. */
const CONNECTIONS = [
  {
    id: 'connection-1',
    aspspName: 'Banco Santander',
    aspspCountry: 'ES',
    status: 'active',
    validUntil: '2027-06-01T10:00:00.000Z',
    links: [
      {
        id: 'link-synced',
        displayName: null,
        ibanLast4: '1332',
        currency: 'EUR',
        productId: 'product-synced',
        syncedThrough: '2026-11-20',
      },
      {
        id: 'link-pending',
        displayName: null,
        ibanLast4: '5766',
        currency: 'EUR',
        productId: 'product-pending',
        syncedThrough: null,
      },
      {
        id: 'link-unmapped',
        displayName: null,
        ibanLast4: '9999',
        currency: 'EUR',
        productId: null,
        syncedThrough: null,
      },
    ],
  },
];

function renderPage() {
  respond('accounts.$get', TREE);
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [] });
  respond('bank-sync.connections.$get', CONNECTIONS);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AccountsPage />
    </QueryClientProvider>,
  );
}

describe('accounts page', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('says a product is synced only once its bank account has synced (S5, S11)', async () => {
    renderPage();

    const synced = (await screen.findByText('Hucha sincronizada')).closest('li')!;
    const pending = screen.getByText('Hucha pendiente').closest('li')!;
    const unmapped = screen.getByText('Hucha suelta').closest('li')!;

    expect(within(synced).getByText(m.bank_connections_account_synced())).toBeTruthy();
    // The message of "Sync now" speaks of new movements, which a lasting status cannot know.
    expect(within(synced).queryByText(m.bank_connections_synced())).toBeNull();
    // A mapping whose first fetch never landed is not a sync: it says so instead of "Synced".
    expect(within(pending).getByText(m.bank_connections_first_sync_pending())).toBeTruthy();
    expect(within(pending).queryByText(m.bank_connections_account_synced())).toBeNull();
    expect(within(unmapped).queryByText(m.bank_connections_account_synced())).toBeNull();
    expect(within(unmapped).queryByText(m.bank_connections_first_sync_pending())).toBeNull();
  });
});
