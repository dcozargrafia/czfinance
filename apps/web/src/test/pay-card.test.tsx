import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { NewTransferDialog } from '#/features/transfers/new-transfer-dialog';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Radix's lists need a browser: here a plain input takes the key or the code picked in each.
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({ id, value, onChange }: { id: string; value: string; onChange: (key: string) => void }) => (
    <input data-testid={id} value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock('@dqfinance/ui/select', () => ({
  Select: ({ value, onValueChange }: { value: string; onValueChange: (code: string) => void }) => (
    <input data-testid="debt-currency" value={value} onChange={(event) => onValueChange(event.target.value)} />
  ),
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));

const card = (id: string) => ({ id, name: id, kind: 'credit' });
const product = (id: string, currency: string, cards: object[] = []) => ({
  id,
  name: id,
  currency,
  pockets: [],
  cards,
});

function dialog(owed?: { amount: number; currency: string }) {
  return <NewTransferDialog trigger={<button>Open</button>} defaultTo={{ type: 'card', id: 'visa' }} owed={owed} />;
}

function show(owed?: { amount: number; currency: string }) {
  const client = new QueryClient();
  const wrap = (node: React.ReactNode) => (
    <QueryClientProvider client={client}>
      <AppUiStrings>{node}</AppUiStrings>
    </QueryClientProvider>
  );
  const view = render(wrap(dialog(owed)));
  return (next: { amount: number; currency: string }) => view.rerender(wrap(dialog(next)));
}

const open = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  await screen.findByTestId('debt-currency');
};
const pick = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const amount = (currency: string) => field(`${m.label_amount()} (${currency})`);
const received = (currency: string) => field(`${m.label_received_amount()} (${currency})`);

describe('paying a card proposes what is left (#177)', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
    respond('settings.$get', { currencies: ['EUR', 'USD'] });
    respond('balances.$get', { accounts: [], creditCards: [] });
    respond('accounts.$get', {
      banks: [
        {
          id: 'b',
          name: 'Bank',
          accounts: [
            { id: 'a', products: [product('eur', 'EUR', [card('visa'), card('amex')]), product('usd', 'USD')] },
          ],
        },
      ],
      cashWallets: [],
    });
  });
  afterEach(cleanup);

  it('fills the amount in the currency of the card and leaves the origin to choose', async () => {
    show({ amount: 95.5, currency: 'EUR' });
    await open();
    expect(amount('EUR').value).toBe('95.5');
    expect(screen.getByTestId<HTMLInputElement>('transfer-from').value).toBe('');
  });

  it('keeps a partial payment when the origin is chosen, and sends it', async () => {
    show({ amount: 95.5, currency: 'EUR' });
    await open();
    fireEvent.change(amount('EUR'), { target: { value: '40' } });
    pick('transfer-from', 'product:eur');
    expect(amount('EUR').value).toBe('40');
    fireEvent.submit(amount('EUR').closest('form')!);
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('transfers.$post'))).toBe(true));
    const [args] = calls.find((call) => call.path.endsWith('transfers.$post'))!.args as [{ json: object }];
    expect(args.json).toMatchObject({ amount: 40, debtCurrency: 'EUR', to: { type: 'card', id: 'visa' } });
  });

  it('moves the proposal to what arrives when the money leaves in another currency', async () => {
    show({ amount: 95.5, currency: 'EUR' });
    await open();
    pick('transfer-from', 'product:usd');
    expect(amount('USD').value).toBe('');
    expect(received('EUR').value).toBe('95.5');
    pick('transfer-from', 'product:eur');
    expect(amount('EUR').value).toBe('95.5');
  });

  it('empties the proposal when the debt currency or the destination changes', async () => {
    show({ amount: 95.5, currency: 'EUR' });
    await open();
    pick('debt-currency', 'USD');
    expect(field(m.label_amount()).value).toBe('');
    pick('debt-currency', 'EUR');
    expect(amount('EUR').value).toBe('95.5');
    pick('transfer-to', 'card:amex');
    expect(field(m.label_amount()).value).toBe('');
  });

  it('proposes what is left at each opening, not while it is open', async () => {
    const refresh = show({ amount: 95.5, currency: 'EUR' });
    await open();
    refresh({ amount: 55.5, currency: 'EUR' });
    expect(amount('EUR').value).toBe('95.5');
    fireEvent.click(screen.getByRole('button', { name: m.action_cancel() }));
    await waitFor(() => expect(screen.queryByTestId('debt-currency')).toBeNull());
    await open();
    expect(amount('EUR').value).toBe('55.5');
  });

  it('proposes nothing in the other uses of the dialog', async () => {
    show();
    await open();
    expect(field(m.label_amount()).value).toBe('');
    pick('transfer-from', 'product:eur');
    fireEvent.change(amount('EUR'), { target: { value: '12' } });
    pick('transfer-to', 'card:amex');
    expect(amount('EUR').value).toBe('12');
  });
});
