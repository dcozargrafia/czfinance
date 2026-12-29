import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecurringPage } from '#/features/recurring-expenses/recurring-page';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// A panel opens on its trigger and names its region, so each test reads one form at a time.
vi.mock('@dqfinance/ui/dialog-panel', async () => {
  const { cloneElement, useState } = await import('react');
  return {
    DialogPanel: ({
      trigger,
      title,
      children,
    }: {
      trigger: ReactNode;
      title: string;
      children: (close: () => void) => ReactNode;
    }) => {
      const [open, setOpen] = useState(false);
      return (
        <>
          {cloneElement(trigger as React.ReactElement<{ onClick?: () => void }>, { onClick: () => setOpen(true) })}
          {open && <section aria-label={title}>{children(() => setOpen(false))}</section>}
        </>
      );
    },
  };
});
// A confirmation alert is not the subject: inline it so Delete is reachable.
vi.mock('@dqfinance/ui/alert-dialog', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    AlertDialog: Pass,
    AlertDialogTrigger: Pass,
    AlertDialogContent: Pass,
    AlertDialogHeader: Pass,
    AlertDialogTitle: Pass,
    AlertDialogDescription: Pass,
    AlertDialogFooter: Pass,
    AlertDialogCancel: Pass,
    AlertDialogAction: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
  };
});
// The source picker is a Select, which needs a browser; a native one carries the choice the same way.
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({
    id,
    label,
    options,
    value,
    onChange,
  }: {
    id: string;
    label: string;
    options: { key: string; label: string; currency: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="" />
        {options.map((option) => (
          <option key={option.key} value={option.key}>{`${option.label} · ${option.currency}`}</option>
        ))}
      </select>
    </label>
  ),
}));
vi.mock('@tanstack/react-router', () => ({
  useLocation: (options?: { select?: (location: { hash: string }) => unknown }) =>
    options?.select ? options.select({ hash: '' }) : { hash: '' },
}));

/** One bank with a current account and a savings account, a credit card, and a cash wallet. */
const TREE = {
  banks: [
    {
      id: 'b1',
      name: 'Openbank',
      accounts: [
        {
          id: 'a1',
          name: 'Cuenta',
          last4: '1332',
          products: [
            {
              id: 'p1',
              type: 'checking',
              name: 'Corriente',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [{ id: 'c1', name: 'Visa', kind: 'credit', last4: '0000' }],
              pockets: [],
            },
            {
              id: 'p2',
              type: 'savings',
              name: 'Ahorro',
              currency: 'EUR',
              annualRateBps: null,
              parentProductId: null,
              yieldPayout: null,
              cards: [],
              pockets: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [{ id: 'w1', name: 'Billetera', currency: 'EUR' }],
};

const BALANCES = {
  accounts: [],
  creditCards: [{ ref: { type: 'card', id: 'c1' }, currency: 'EUR', total: 0, debts: [], available: null }],
  inTransit: [],
};

/** A recurring expense paid from the current account, due far away so only it is listed. */
const EXPENSE = {
  id: 're1',
  name: 'Alquiler',
  amount: 500,
  currency: 'EUR',
  source: { type: 'product', id: 'p1', name: 'Corriente', bankName: 'Openbank', last4: '1332' },
  category: { id: 'cat1', name: 'Hogar', system: false },
  frequency: 'monthly',
  startsOn: '2026-01-05',
  nextDueOn: '2099-01-05',
  active: true,
};

/** A monthly move into the savings account that fell due already. */
const TRANSFER = {
  id: 'rt1',
  name: 'Ahorro mensual',
  amount: 150,
  currency: 'EUR',
  from: { type: 'product', id: 'p1', name: 'Corriente' },
  to: { type: 'product', id: 'p2', name: 'Ahorro' },
  frequency: 'monthly',
  startsOn: '2026-01-05',
  nextDueOn: '2020-01-05',
  active: true,
};

/** Each test renders only the rows its behavior is about. */
function renderPage({ expenses = [], transfers = [] }: { expenses?: unknown[]; transfers?: unknown[] } = {}) {
  respond('accounts.$get', TREE);
  respond('balances.$get', BALANCES);
  respond('recurring-expenses.$get', expenses);
  respond('incomes.$get', []);
  respond('recurring-transfers.$get', transfers);
  respond('card-statements.cycles.$get', []);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RecurringPage />
    </QueryClientProvider>,
  );
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));
const countOf = (path: string) => calls.filter((entry) => entry.path.endsWith(path)).length;
const region = (name: string) => within(screen.getByRole('region', { name }));
const conversionCalls = () =>
  calls.filter((entry) => entry.path.endsWith('recurring-transfers.from-expense.:id.$post'));
/** The conversions that would write: the preview asks the same route without carrying the flag. */
const conversionWrites = () =>
  conversionCalls().filter((entry) => !(entry.args[0] as { json: { preview?: boolean } }).json.preview);
const isPreview = (args: unknown[]) => Boolean((args[0] as { json?: { preview?: boolean } }).json?.preview);

describe('recurring transfers on the recurring screen', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('never offers a card on either side of a new recurring transfer', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: m.recurring_transfer_new() }));

    const from = region(m.recurring_transfer_new()).getByLabelText(m.label_from());
    const to = region(m.recurring_transfer_new()).getByLabelText(m.label_to());

    // A card payment is debt, not money moving between the user's own accounts (S3).
    expect(within(from).queryByRole('option', { name: /Visa/ })).toBeNull();
    expect(within(to).queryByRole('option', { name: /Visa/ })).toBeNull();
    expect(await within(to).findByRole('option', { name: 'Ahorro · EUR' })).toBeTruthy();
    expect(within(to).getByRole('option', { name: 'Billetera · EUR' })).toBeTruthy();
  });

  it('confirms a due transfer with the amount edited on the row', async () => {
    renderPage({ transfers: [TRANSFER] });

    const amount = await screen.findByLabelText(`${m.label_amount()} (EUR)`);
    fireEvent.change(amount, { target: { value: '25.50' } });
    fireEvent.submit(amount.closest('form')!);

    await waitFor(() => expect(call('recurring-transfers.:id.confirm.$post')).toBeTruthy());
    expect(call('recurring-transfers.:id.confirm.$post')?.args[0]).toEqual({
      param: { id: 'rt1' },
      json: { amountCents: 2550 },
    });
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_transfer_confirmed(), expect.anything()),
    );
  });

  it('skips a due transfer without recording anything', async () => {
    renderPage({ transfers: [TRANSFER] });
    respond('recurring-transfers.:id.skip.$post', { nextDueOn: '2020-02-05', skippedOn: '2020-01-05' });

    fireEvent.click(await screen.findByRole('button', { name: m.action_skip() }));

    await waitFor(() => expect(call('recurring-transfers.:id.skip.$post')).toBeTruthy());
    expect(call('recurring-transfers.:id.skip.$post')?.args[0]).toEqual({ param: { id: 'rt1' } });
  });

  it('shows the API message when the transfer was already confirmed, and reads the list again', async () => {
    renderPage({ transfers: [TRANSFER] });
    const alreadyConfirmed = m.error_recurring_transfer_already_confirmed();
    fail('recurring-transfers.:id.confirm.$post', 409, 'recurring_transfer_already_confirmed', alreadyConfirmed);
    const readsBefore = countOf('recurring-transfers.$get');

    const amount = await screen.findByLabelText(`${m.label_amount()} (EUR)`);
    fireEvent.submit(amount.closest('form')!);

    expect(await screen.findByText(alreadyConfirmed)).toBeTruthy();
    await waitFor(() => expect(countOf('recurring-transfers.$get')).toBeGreaterThan(readsBefore));
  });

  it('still confirms a due recurring expense with the amount edited on its row', async () => {
    renderPage({ expenses: [{ ...EXPENSE, nextDueOn: '2020-01-05' }] });

    const amount = await screen.findByLabelText(`${m.label_amount()} (EUR)`);
    fireEvent.change(amount, { target: { value: '510' } });
    fireEvent.submit(amount.closest('form')!);

    await waitFor(() => expect(call('recurring-expenses.:id.confirm.$post')).toBeTruthy());
    expect(call('recurring-expenses.:id.confirm.$post')?.args[0]).toEqual({
      param: { id: 're1' },
      json: { amount: 510, primaryAmount: undefined },
    });
  });

  it('converts a recurring expense keeping its movements as expenses', async () => {
    renderPage({ expenses: [EXPENSE] });

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_convert_action() }));
    const panel = region(m.recurring_convert_title());
    const destination = panel.getByLabelText(m.label_to());
    // The expense already left the current account, and a card can never receive it.
    expect(within(destination).queryByRole('option', { name: 'Corriente · EUR' })).toBeNull();
    expect(within(destination).queryByRole('option', { name: /Visa/ })).toBeNull();

    fireEvent.change(destination, { target: { value: 'product:p2' } });
    fireEvent.submit(destination.closest('form')!);

    await waitFor(() => expect(call('recurring-transfers.from-expense.:id.$post')).toBeTruthy());
    expect(call('recurring-transfers.from-expense.:id.$post')?.args[0]).toEqual({
      param: { id: 're1' },
      json: { to: { type: 'product', id: 'p2' }, history: 'keep' },
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(m.toast_recurring_converted()));
  });

  it('says converting the past movements is not available yet, and cannot be confirmed', async () => {
    renderPage({ expenses: [EXPENSE] });

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_convert_action() }));
    const panel = region(m.recurring_convert_title());
    fireEvent.change(panel.getByLabelText(m.label_to()), { target: { value: 'product:p2' } });
    fireEvent.click(panel.getByRole('radio', { name: m.recurring_convert_convert() }));

    // This deployment answers no preview, so the answer that needs one cannot be confirmed.
    expect(await panel.findByText(m.recurring_convert_unavailable())).toBeTruthy();
    const submit = () => panel.getByRole('button', { name: m.recurring_convert_title() }) as HTMLButtonElement;
    expect(submit().disabled).toBe(true);
    expect(conversionWrites()).toEqual([]);

    // Keeping them is still available, so the dialog is never a dead end.
    fireEvent.click(panel.getByRole('radio', { name: m.recurring_convert_keep() }));
    expect(submit().disabled).toBe(false);
  });

  it('reads the preview again when the movements changed before the conversion, and says nothing changed', async () => {
    renderPage({ expenses: [EXPENSE] });
    respond('recurring-transfers.from-expense.:id.$post', {
      preview: { movements: 3, totalCents: 24000, currency: 'EUR' },
    });

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_convert_action() }));
    const panel = region(m.recurring_convert_title());
    fireEvent.change(panel.getByLabelText(m.label_to()), { target: { value: 'product:p2' } });
    fireEvent.click(panel.getByRole('radio', { name: m.recurring_convert_convert() }));
    const total = formatMoney(240, 'EUR');
    expect(await panel.findByText(m.recurring_convert_preview({ count: 3, total }))).toBeTruthy();

    // A movement landed while the dialog was open: the conversion is refused and the count is stale.
    const changed = 'The movements changed, so nothing was converted. Check them and try again.';
    fail('recurring-transfers.from-expense.:id.$post', 409, 'recurring_conversion_history_changed', changed);
    respond(
      'recurring-transfers.from-expense.:id.$post',
      { preview: { movements: 5, totalCents: 40000, currency: 'EUR' } },
      isPreview,
    );
    fireEvent.submit(panel.getByRole('button', { name: m.recurring_convert_title() }).closest('form')!);

    expect(await panel.findByText(changed)).toBeTruthy();
    const freshTotal = formatMoney(400, 'EUR');
    expect(await panel.findByText(m.recurring_convert_preview({ count: 5, total: freshTotal }))).toBeTruthy();
    expect(conversionWrites().length).toBe(1);
  });

  it('says how many movements converting them too rewrites, and lets it be confirmed', async () => {
    renderPage({ expenses: [EXPENSE] });
    respond('recurring-transfers.from-expense.:id.$post', {
      preview: { movements: 3, totalCents: 24000, currency: 'EUR' },
    });

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_convert_action() }));
    const panel = region(m.recurring_convert_title());
    fireEvent.change(panel.getByLabelText(m.label_to()), { target: { value: 'product:p2' } });
    fireEvent.click(panel.getByRole('radio', { name: m.recurring_convert_convert() }));

    const total = formatMoney(240, 'EUR');
    expect(await panel.findByText(m.recurring_convert_preview({ count: 3, total }))).toBeTruthy();
    const submit = panel.getByRole('button', { name: m.recurring_convert_title() }) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);

    fireEvent.submit(submit.closest('form')!);
    await waitFor(() => expect(conversionWrites().length).toBe(1));
    expect(conversionWrites()[0]?.args[0]).toEqual({
      param: { id: 're1' },
      json: { to: { type: 'product', id: 'p2' }, history: 'convert' },
    });
  });
});
