import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { categoriesQuery, type Category } from '#/features/categories/categories-api';
import { RecurringPage } from '#/features/recurring-expenses/recurring-page';
import { formatDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// A panel opens on its trigger and names its region, so the test reads the prefilled form.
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
// Radix selects need a browser; a native select carries the chosen value the same way.
vi.mock('@dqfinance/ui/select', () => ({
  Select: ({
    children,
    value,
    defaultValue,
    onValueChange,
    name,
    required,
  }: {
    children?: ReactNode;
    value?: string;
    defaultValue?: string;
    onValueChange?: (value: string) => void;
    name?: string;
    required?: boolean;
  }) => (
    <select
      name={name}
      value={value}
      defaultValue={value === undefined ? (defaultValue ?? '') : undefined}
      onChange={(event) => onValueChange?.(event.target.value)}
      required={required}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => (
    <option value={value}>{typeof children === 'string' ? children : value}</option>
  ),
}));
// The source picker is a Select too; the native one carries the choice the same way.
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
              cards: [],
              pockets: [],
            },
          ],
        },
      ],
    },
  ],
  cashWallets: [],
};

const BALANCES = { accounts: [], creditCards: [], inTransit: [], netWorth: [] };
const CATEGORIES: Category[] = [
  { id: 'c1', kind: 'expense', name: 'Streaming', systemKey: null, icon: 'utensils', color: 'moss' },
];

/** A monthly charge the API detected: three unlinked movements of the same subscription. */
const SUGGESTION = {
  key: 'expense|name|netflix|EUR|monthly',
  name: 'Netflix',
  frequency: 'monthly',
  amountCents: 1299,
  amount: 12.99,
  currency: 'EUR',
  source: { type: 'product', id: 'p1' },
  categoryId: 'c1',
  lastChargeOn: '2026-11-05',
  startsOn: '2026-12-05',
  chargeCount: 3,
  movementIds: ['t1', 't2', 't3'],
};

function respondForPage({ suggestions = [SUGGESTION] }: { suggestions?: unknown[] } = {}) {
  respond('accounts.$get', TREE);
  respond('balances.$get', BALANCES);
  respond('settings.$get', { settings: { currencies: ['EUR'] } });
  respond('recurring-expenses.$get', []);
  respond('recurring-expenses.suggestions.$get', suggestions);
  respond('incomes.$get', []);
  respond('recurring-transfers.$get', []);
  respond('card-statements.cycles.$get', []);
  respond('categories.$get', CATEGORIES);
  respond('recurring-expenses.$post', { id: 're1', nextDueOn: '2026-12-05', linkedMovements: 3 });
  respond('recurring-expenses.suggestions.dismiss.$post', { key: SUGGESTION.key });
}

/** `seedForm` holds the category list ready before the prefilled form mounts. */
function renderPage({ seedForm = false }: { seedForm?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  if (seedForm) {
    client.setQueryData(categoriesQuery('expense', true).queryKey, CATEGORIES);
  }
  render(
    <QueryClientProvider client={client}>
      <RecurringPage />
    </QueryClientProvider>,
  );
}

const call = (path: string) => calls.find((entry) => entry.path.endsWith(path));

describe('detected subscription suggestions', () => {
  beforeEach(() => {
    resetApi();
    setLocale('en', { reload: false });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists one detected subscription with its copy and both actions', async () => {
    respondForPage();
    renderPage();

    expect(await screen.findByText(m.recurring_suggestions_title())).toBeTruthy();
    expect(screen.getByText(m.recurring_suggestions_note())).toBeTruthy();
    expect(screen.getByText('Netflix')).toBeTruthy();
    expect(screen.getByText(m.frequency_monthly())).toBeTruthy();
    expect(await screen.findByText('Openbank · Corriente')).toBeTruthy();
    expect(screen.getByText(formatMoney(12.99, 'EUR'))).toBeTruthy();
    expect(
      screen.getByText(
        m.recurring_suggestions_charges({ count: SUGGESTION.chargeCount, date: formatDay(SUGGESTION.lastChargeOn) }),
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: m.recurring_suggestions_convert() })).toBeTruthy();
    expect(screen.getByRole('button', { name: m.action_dismiss() })).toBeTruthy();
  });

  it('dismisses a suggestion with its key and drops the row from the list', async () => {
    respondForPage();
    // Once the dismissal is remembered, the suggestions list no longer carries the row.
    respond('recurring-expenses.suggestions.$get', [], () =>
      calls.some((entry) => entry.path.endsWith('recurring-expenses.suggestions.dismiss.$post')),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: m.action_dismiss() }));

    await waitFor(() => expect(call('recurring-expenses.suggestions.dismiss.$post')).toBeTruthy());
    expect(call('recurring-expenses.suggestions.dismiss.$post')?.args[0]).toEqual({ json: { key: SUGGESTION.key } });
    await waitFor(() => expect(screen.queryByText('Netflix')).toBeNull());
    expect(screen.queryByText(m.recurring_suggestions_title())).toBeNull();
  });

  it('opens the prefilled form and links the past movements when converted', async () => {
    respondForPage();
    renderPage({ seedForm: true });

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_suggestions_convert() }));
    const panel = within(screen.getByRole('region', { name: m.recurring_suggestions_convert() }));

    expect((panel.getByLabelText(m.label_name()) as HTMLInputElement).value).toBe('Netflix');
    expect((panel.getByLabelText(m.label_amount()) as HTMLInputElement).value).toBe('12.99');
    expect((document.querySelector('select[name="frequency"]') as HTMLSelectElement).value).toBe('monthly');
    expect((panel.getByLabelText(m.recurring_starts_on()) as HTMLInputElement).value).toBe('2026-12-05');
    expect((panel.getByLabelText(m.label_source()) as HTMLSelectElement).value).toBe('product:p1');
    await waitFor(() =>
      expect((document.querySelector('select[name="categoryId"]') as HTMLSelectElement).value).toBe('c1'),
    );

    fireEvent.submit(panel.getByRole('button', { name: m.action_create() }).closest('form')!);

    await waitFor(() => expect(call('recurring-expenses.$post')).toBeTruthy());
    expect(call('recurring-expenses.$post')?.args[0]).toMatchObject({
      json: {
        name: 'Netflix',
        amount: 12.99,
        source: { type: 'product', id: 'p1' },
        categoryId: 'c1',
        frequency: 'monthly',
        startsOn: '2026-12-05',
        linkMovements: ['t1', 't2', 't3'],
      },
    });
  });

  it('keeps the plain new recurring form empty and posting no linked movements', async () => {
    respondForPage({ suggestions: [] });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: m.recurring_new() }));
    const panel = within(screen.getByRole('region', { name: m.recurring_new() }));
    expect((panel.getByLabelText(m.label_name()) as HTMLInputElement).value).toBe('');
    expect((panel.getByLabelText(m.label_amount()) as HTMLInputElement).value).toBe('');
    expect((panel.getByLabelText(m.recurring_starts_on()) as HTMLInputElement).value).toBe(today());

    const source = panel.getByLabelText(m.label_source());
    await waitFor(() => expect(within(source).getByRole('option', { name: /Corriente/ })).toBeTruthy());
    fireEvent.change(panel.getByLabelText(m.label_name()), { target: { value: 'Gym' } });
    fireEvent.change(panel.getByLabelText(m.label_amount()), { target: { value: '30' } });
    fireEvent.change(source, { target: { value: 'product:p1' } });
    await waitFor(() => expect(document.querySelector('select[name="categoryId"]')).toBeTruthy());
    await waitFor(() =>
      expect((document.querySelector('select[name="categoryId"]') as HTMLSelectElement).value).toBe('c1'),
    );
    expect((document.querySelector('select[name="frequency"]') as HTMLSelectElement).value).toBe('monthly');
    const createButton = panel.getByRole('button', { name: m.action_create() }) as HTMLButtonElement;
    expect(createButton.disabled).toBe(false);
    fireEvent.submit(createButton.closest('form')!);

    await waitFor(() => expect(call('recurring-expenses.$post')).toBeTruthy());
    const json = (call('recurring-expenses.$post')?.args[0] as { json: Record<string, unknown> }).json;
    expect(json).toMatchObject({
      name: 'Gym',
      amount: 30,
      source: { type: 'product', id: 'p1' },
      categoryId: 'c1',
      frequency: 'monthly',
      startsOn: today(),
    });
    expect(json.linkMovements).toBeUndefined();
  });

  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...SUGGESTION,
      key: `${SUGGESTION.key}|${index + 1}`,
      name: `Plan ${index + 1}`,
    }));
  // The badge shares the paragraph, so the name is its first text node.
  const shownPlans = () => screen.getAllByText(/^Plan \d+$/).map((element) => element.firstChild?.textContent);

  it('shows the first three and, on View all, the rest with the focus on the first new one (#180)', async () => {
    respondForPage({ suggestions: many(11) });
    renderPage();

    const viewAll = await screen.findByRole('button', { name: m.recurring_suggestions_view_all({ count: 11 }) });
    expect(shownPlans()).toEqual(['Plan 1', 'Plan 2', 'Plan 3']);

    fireEvent.click(viewAll);

    expect(shownPlans()).toHaveLength(11);
    expect(screen.queryByRole('button', { name: /View all/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('Plan 4').closest('li'));
    expect(screen.getAllByRole('button', { name: m.recurring_suggestions_convert() })).toHaveLength(11);
    expect(screen.getAllByRole('button', { name: m.action_dismiss() })).toHaveLength(11);
  });

  it('brings the next suggestion in when a shown one is dismissed, and needs no button for three (#180)', async () => {
    respondForPage({ suggestions: many(4) });
    respond('recurring-expenses.suggestions.$get', many(4).slice(1), () =>
      calls.some((entry) => entry.path.endsWith('recurring-expenses.suggestions.dismiss.$post')),
    );
    renderPage();

    await screen.findByRole('button', { name: m.recurring_suggestions_view_all({ count: 4 }) });
    fireEvent.click(screen.getAllByRole('button', { name: m.action_dismiss() })[0]!);

    await waitFor(() => expect(shownPlans()).toEqual(['Plan 2', 'Plan 3', 'Plan 4']));
    expect(screen.queryByRole('button', { name: /View all/ })).toBeNull();
  });

  it('renders no suggestions section when there is nothing to suggest', async () => {
    respondForPage({ suggestions: [] });
    renderPage();

    expect(await screen.findByText(m.recurring_empty())).toBeTruthy();
    await waitFor(() => expect(call('recurring-expenses.suggestions.$get')).toBeTruthy());
    expect(screen.queryByText(m.recurring_suggestions_title())).toBeNull();
    expect(screen.queryByRole('button', { name: m.recurring_suggestions_convert() })).toBeNull();
  });
});
