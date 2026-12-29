import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Children, isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from '#/features/bank-sync/inbox-page';
import { ImportPage } from '#/features/transactions/import-page';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { AppUiStrings } from '#/shared/ui/app-ui-strings';
import { calls, fail, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('#/features/accounts/sources', () => ({
  useOpenSources: () => ({
    sources: [{ key: 'product:p1', ref: { type: 'product', id: 'p1' }, label: 'Account', currency: 'EUR' }],
  }),
}));
vi.mock('#/features/accounts/source-select', () => ({
  SourceSelect: ({ label, onChange }: { label: string; onChange: (key: string) => void }) => (
    <button onClick={() => onChange('product:p1')}>{label}</button>
  ),
}));
// Radix selects need a browser; a native one reads the trigger's label and carries the same choice.
vi.mock('@dqfinance/ui/select', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const SelectTrigger = () => null;
  return {
    Select: ({ value, onValueChange, children }: Record<string, never> & { children: ReactNode }) => {
      const trigger = Children.toArray(children).find((child) => isValidElement(child) && child.type === SelectTrigger);
      const props = (isValidElement(trigger) ? trigger.props : {}) as { 'aria-label'?: string };
      return (
        <select
          aria-label={props['aria-label']}
          value={value}
          onChange={(event) => (onValueChange as (next: string) => void)(event.target.value)}
        >
          {children}
        </select>
      );
    },
    SelectTrigger,
    SelectValue: () => null,
    SelectContent: Pass,
    SelectItem: ({ value, children }: { value: string; children: ReactNode }) => (
      <option value={value}>{children}</option>
    ),
  };
});

const pending = (suggested: boolean) => ({
  key: 'due:netflix:2026-11-10',
  name: 'Netflix',
  dueOn: '2026-11-10',
  recordedOn: null,
  amount: 12.99,
  suggested,
});
const recorded = {
  key: 'movement:gym',
  name: 'Gym',
  dueOn: null,
  recordedOn: '2026-11-12',
  amount: 30,
  suggested: true,
};

const wrap = (page: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>, { wrapper: AppUiStrings });
};
const billField = (title: string) => screen.getByLabelText(m.bill_row({ title })) as HTMLSelectElement;
const bodies = (path: string) =>
  calls.filter((entry) => entry.path.endsWith(path)).map((entry) => (entry.args[0] as { json: unknown }).json);

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('a charge that may be a recurring expense, in the import (#171)', () => {
  const previewRow = (over: Record<string, unknown>) => ({
    type: 'expense',
    amount: 12.99,
    occurredAt: '2026-11-10',
    description: null,
    categoryId: 'other',
    categoryName: 'Other expenses',
    suggestedTitle: null,
    duplicate: false,
    possibleDuplicate: false,
    bills: [],
    ...over,
  });
  const rows = [
    previewRow({ title: 'NETFLIX.COM', bills: [pending(true)] }),
    previewRow({ title: 'CENA', bills: [pending(false)] }),
    previewRow({ title: 'RECIBO', amount: 31, bills: [recorded] }),
  ];
  const isDryRun = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;

  async function openPreview() {
    respond('transactions.import.$post', { created: 0, joined: 0, skipped: 0, rows }, isDryRun);
    wrap(<ImportPage />);
    fireEvent.click(screen.getByText(m.label_source()));
    fireEvent.change(screen.getByLabelText(m.import_paste()), {
      target: {
        value:
          'fecha,concepto,importe\n2026-11-10,NETFLIX.COM,-12.99\n2026-11-10,CENA,-12.99\n2026-11-10,RECIBO,-31.00',
      },
    });
    await screen.findByLabelText(m.bill_row({ title: 'CENA' }));
  }
  const submitted = () =>
    (bodies('transactions.import.$post') as { dryRun: boolean; rows: { bill?: string }[] }[])
      .find((json) => !json.dryRun)
      ?.rows.map((row) => row.bill);
  const submit = () => fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 3 }) }));

  it('preselects the suggested bill, marks the other charge, and sends each pick', async () => {
    await openPreview();
    expect(billField('NETFLIX.COM').value).toBe('due:netflix:2026-11-10');
    expect(billField('CENA').value).toBe('');
    expect(screen.getAllByText(m.bill_maybe())).toHaveLength(1);
    expect(screen.getByText(m.bill_recorded({ name: 'Gym', day: formatDay('2026-11-12') }))).toBeTruthy();
    // A bill names its charge, so only the other expense keeps a title field.
    expect(screen.queryByLabelText(m.title_row({ title: 'NETFLIX.COM' }))).toBeNull();
    expect(screen.getByLabelText(m.title_row({ title: 'CENA' }))).toBeTruthy();

    submit();
    await waitFor(() => expect(submitted()).toEqual(['due:netflix:2026-11-10', undefined, 'movement:gym']));
  });

  it('takes the bill from the charge that had it, and lets a charge be another expense', async () => {
    await openPreview();
    fireEvent.change(billField('CENA'), { target: { value: 'due:netflix:2026-11-10' } });
    expect(billField('NETFLIX.COM').value).toBe('');
    fireEvent.change(billField('RECIBO'), { target: { value: '' } });
    submit();
    await waitFor(() => expect(submitted()).toEqual([undefined, 'due:netflix:2026-11-10', undefined]));
  });

  it('says beside the button what the import does to the bills, and follows each pick', async () => {
    await openPreview();
    const summary = () => screen.getAllByRole('status')[0]!.textContent;
    expect(summary()).toBe(`${m.bill_summary_joins({ count: 1 })} ${m.bill_summary_pays({ count: 1 })}`);
    fireEvent.change(billField('RECIBO'), { target: { value: '' } });
    expect(summary()).toBe(m.bill_summary_pays({ count: 1 }));
    fireEvent.change(billField('NETFLIX.COM'), { target: { value: '' } });
    expect(summary()).toBe('');
  });

  it('says why a refused import wrote nothing and reads the preview again', async () => {
    fail('transactions.import.$post', 409, 'bill_changed', 'Changed', (args) => !isDryRun(args));
    await openPreview();
    const before = bodies('transactions.import.$post').length;
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('Changed');
    await waitFor(() => expect(bodies('transactions.import.$post').length).toBe(before + 2));
  });
});

describe('a charge that may be a recurring expense, in the inbox (#171)', () => {
  const row = (over: Record<string, unknown>) => ({
    type: 'expense',
    amountCents: 1299,
    currency: 'EUR',
    bookedOn: '2026-11-10',
    description: null,
    duplicate: false,
    possibleDuplicate: false,
    pairRowId: null,
    absorbedInto: null,
    suggestedCategoryId: null,
    suggestedTitle: null,
    bills: [],
    ...over,
  });

  function openInbox() {
    respond('categories.$get', [{ id: 'food', kind: 'expense', name: 'Food', systemKey: null }]);
    respond('bank-sync.inbox.accept.$post', { accepted: 2, skipped: [] });
    respond('bank-sync.inbox.$get', {
      pending: 3,
      pairs: [],
      groups: [
        {
          linkId: 'link',
          bank: 'Openbank',
          displayName: null,
          ibanLast4: null,
          productId: 'p1',
          currency: 'EUR',
          rows: [
            row({ id: 'a', title: 'NETFLIX.COM', bills: [pending(true)], suggestedCategoryId: 'food' }),
            row({ id: 'b', title: 'CENA', suggestedCategoryId: 'food' }),
            row({ id: 'c', title: 'RECIBO', bills: [recorded] }),
          ],
        },
      ],
    });
    wrap(<InboxPage />);
  }
  const tick = (title: string) =>
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title }) }));

  it('accepts the ticked rows with their bill, and without a title or a category of their own', async () => {
    openInbox();
    await screen.findByLabelText(m.bill_row({ title: 'NETFLIX.COM' }));
    expect(screen.queryByLabelText(m.inbox_category_row({ title: 'NETFLIX.COM' }))).toBeNull();
    tick('NETFLIX.COM');
    tick('CENA');
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 2 }) }));
    await waitFor(() =>
      expect(bodies('bank-sync.inbox.accept.$post')).toEqual([
        { rowIds: ['a', 'b'], bills: { a: 'due:netflix:2026-11-10' }, categoryIds: { b: 'food' } },
      ]),
    );
  });

  it('says over the button what accepting does to the bills, for the ticked rows only', async () => {
    openInbox();
    await screen.findByLabelText(m.bill_row({ title: 'RECIBO' }));
    // The first live region counts the ticked rows; the second only speaks when the bills change.
    const summary = () => screen.getAllByRole('status')[1]!.textContent;
    expect(summary()).toBe('');
    tick('CENA');
    expect(summary()).toBe('');
    tick('RECIBO');
    expect(summary()).toBe(m.bill_summary_joins({ count: 1 }));
    tick('NETFLIX.COM');
    expect(summary()).toBe(`${m.bill_summary_joins({ count: 1 })} ${m.bill_summary_pays({ count: 1 })}`);
    fireEvent.change(billField('RECIBO'), { target: { value: '' } });
    expect(summary()).toBe(m.bill_summary_pays({ count: 1 }));
  });
});
