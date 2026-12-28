import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { NewAccountPage } from '#/features/accounts/new-account-page';
import { NewCardPage } from '#/features/accounts/new-card-page';
import { NewPocketPage } from '#/features/transfers/new-pocket-page';
import TransactionForm from '#/features/transactions/new-transaction-form';
import { NewTransferForm } from '#/features/transfers/new-transfer-dialog';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#/features/auth/auth-client', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'u1' } } }) },
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children?: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
}));

const product = (id: string, name: string) => ({
  id,
  type: 'savings',
  name,
  currency: 'EUR',
  annualRateBps: null,
  parentProductId: null,
  yieldPayout: null,
  cards: [],
  pockets: [],
});

const ACCOUNTS = {
  banks: [
    {
      id: 'b1',
      name: 'Openbank',
      accounts: [
        { id: 'a1', name: 'Cuenta', last4: '1332', products: [product('p1', 'Main'), product('p2', 'Other')] },
      ],
    },
  ],
  cashWallets: [],
};

function show(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>, { wrapper: AppUiStrings });
}

const sent = (path: string) =>
  (calls.find((entry) => entry.path.endsWith(path))?.args[0] as { json: unknown } | undefined)?.json;

const amountField = (label: string) => screen.findByLabelText(label) as Promise<HTMLInputElement>;

beforeEach(() => {
  resetApi();
  setLocale('en', { reload: false });
  respond('accounts.$get', ACCOUNTS);
  respond('categories.$get', [
    { id: 'c1', kind: 'expense', name: 'Food', systemKey: null, icon: 'utensils', color: 'moss' },
  ]);
  respond('settings.$get', { settings: { currencies: ['EUR'], primaryCurrency: 'EUR', country: 'ES' } });
  respond('balances.$get', { accounts: [], creditCards: [], inTransit: [], netWorth: [] });
  respond('transactions.$get', []);
});
afterEach(cleanup);

describe('the in-transit checkbox of a transfer', () => {
  const inTransit = () =>
    screen.findByRole('checkbox', { name: new RegExp(`^${m.transfers_in_transit()}`) }) as Promise<HTMLInputElement>;

  function openTransfer() {
    show(
      <NewTransferForm
        close={() => {}}
        defaultFrom={{ type: 'product', id: 'p1' }}
        defaultTo={{ type: 'product', id: 'p2' }}
      />,
    );
  }

  async function submitTransfer() {
    fireEvent.change(await amountField(`${m.label_amount()} (EUR)`), { target: { value: '20' } });
    // A submit, not a click: happy-dom flags every value of a min 0.01, step 0.01 input as a mismatch.
    fireEvent.submit(screen.getByRole('button', { name: m.transfers_submit() }).closest('form')!);
    await waitFor(() => expect(sent('transfers.$post')).toBeTruthy());
  }

  it('sends false when it is left alone', async () => {
    openTransfer();
    expect((await inTransit()).checked).toBe(false);
    await submitTransfer();
    expect(sent('transfers.$post')).toMatchObject({ amount: 20, inTransit: false });
  });

  it('sends true once its text is clicked', async () => {
    openTransfer();
    await inTransit();
    await userEvent.click(screen.getByText(m.transfers_in_transit()));
    await submitTransfer();
    expect(sent('transfers.$post')).toMatchObject({ inTransit: true });
  });

  it('toggles with the space bar and goes back with the form reset', async () => {
    openTransfer();
    const checkbox = await inTransit();
    checkbox.focus();
    await userEvent.keyboard(' ');
    expect(checkbox.checked).toBe(true);
    expect(new FormData(checkbox.form!).get('inTransit')).toBe('on');
    checkbox.form!.reset();
    expect(checkbox.checked).toBe(false);
  });
});

describe('the amount label of a transfer', () => {
  it.each(['en', 'es'] as const)('names a currency only once a source is chosen (%s)', async (locale) => {
    setLocale(locale, { reload: false });
    show(<NewTransferForm close={() => {}} />);
    expect((await amountField(m.label_amount())).name).toBe('amount');
    cleanup();

    show(<NewTransferForm close={() => {}} defaultFrom={{ type: 'product', id: 'p1' }} />);
    expect((await amountField(`${m.label_amount()} (EUR)`)).name).toBe('amount');
  });
});

describe('the pages that create an account, a card or a pocket', () => {
  it.each([
    ['account', () => <NewAccountPage />],
    ['card', () => <NewCardPage />],
    ['pocket', () => <NewPocketPage productId="p1" />],
  ])('have one Create button, inside the form so Enter submits it: %s (#182)', async (_name, page) => {
    show(page());
    const create = (await screen.findByRole('button', { name: m.action_create() })) as HTMLButtonElement;
    expect(create.type).toBe('submit');
    expect(create.closest('form')).not.toBeNull();
  });
});

describe('the large amount field', () => {
  it('takes the focus in a new movement and refuses zero', async () => {
    show(<TransactionForm close={() => {}} />);
    const amount = await amountField(m.label_amount());
    expect(document.activeElement).toBe(amount);
    expect(amount.name).toBe('amount');
    expect(amount.inputMode).toBe('decimal');
    expect([amount.type, amount.min, amount.step, amount.required]).toEqual(['number', '0.01', '0.01', true]);
  });

  it('leaves the focus on the name of a pocket and sends the money set aside', async () => {
    respond('products.$post', { id: 'k1' });
    show(<NewPocketPage productId="p1" />);
    const amount = await amountField(m.accounts_new_pocket_amount());
    const name = screen.getByLabelText(m.label_name());
    expect(document.activeElement).toBe(name);
    expect(amount.inputMode).toBe('decimal');
    expect([amount.name, amount.min, amount.step, amount.required]).toEqual(['amount', '0', '0.01', false]);

    fireEvent.change(name, { target: { value: 'Viaje' } });
    fireEvent.change(amount, { target: { value: '150.5' } });
    fireEvent.submit(amount.form!);
    await waitFor(() => expect(sent('transfers.$post')).toMatchObject({ amount: 150.5 }));
  });

  it('accepts a negative opening balance and submits it with its currency', async () => {
    show(<NewAccountPage />);
    const amount = await amountField(m.accounts_new_opening());
    expect(amount.inputMode).toBe('decimal');
    expect([amount.min, amount.step, amount.required]).toEqual(['', '0.01', false]);
    fireEvent.change(amount, { target: { value: '-40.25' } });
    const form = new FormData(amount.form!);
    expect(form.get('openingBalance')).toBe('-40.25');
    expect(form.get('currency')).toBe('EUR');
  });
});
