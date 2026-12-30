import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Children, isValidElement, type ReactNode } from 'react';
import { toast } from 'sonner';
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

const side = (over: Record<string, unknown> = {}) => ({
  key: 'leg:t1:from',
  kind: 'recorded',
  transferId: 't1',
  other: 'Savings',
  on: '2026-11-09',
  amount: 200,
  inTransit: false,
  suggested: true,
  ...over,
});
const matchField = (title: string) => screen.getByLabelText(m.match_row({ title })) as HTMLSelectElement;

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
    transfers: [],
    ...over,
  });
  const rows = [
    previewRow({ title: 'NETFLIX.COM', bills: [pending(true)] }),
    previewRow({ title: 'CENA', bills: [pending(false)] }),
    previewRow({ title: 'RECIBO', amount: 31, bills: [recorded] }),
  ];
  const isDryRun = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;

  async function openPreview() {
    respond('transactions.import.$post', { created: 0, settledIncomes: [], joined: 0, skipped: 0, rows }, isDryRun);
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
    transfers: [],
    ...over,
  });

  function openInbox() {
    respond('categories.$get', [{ id: 'food', kind: 'expense', name: 'Food', systemKey: null }]);
    respond('bank-sync.inbox.accept.$post', { accepted: 2, settledIncomes: [], skipped: [] });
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

describe('a movement that is already a transfer, in the import (#242, #244)', () => {
  const day = formatDay('2026-11-09');
  const previewRow = (over: Record<string, unknown>) => ({
    type: 'expense',
    amount: 200,
    occurredAt: '2026-11-10',
    description: null,
    categoryId: 'other',
    categoryName: 'Other expenses',
    suggestedTitle: null,
    suggestedCategoryId: null,
    duplicate: false,
    possibleDuplicate: false,
    bills: [],
    transfers: [],
    ...over,
  });
  const payment = side({ key: 'payment:p1', kind: 'payment', transferId: null, other: 'Visa', suggested: false });
  const rows = [
    previewRow({ title: 'TRASPASO', transfers: [side()] }),
    previewRow({ title: 'RECIBO TARJETA', transfers: [payment] }),
    previewRow({
      title: 'CUOTA',
      bills: [pending(false)],
      transfers: [side({ key: 'leg:t2:from', suggested: false })],
    }),
  ];
  const isDryRun = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;

  async function openPreview() {
    respond(
      'transactions.import.$post',
      { created: 1, settledIncomes: [], joined: 0, matched: 2, skipped: 0, rows },
      () => true,
    );
    wrap(<ImportPage />);
    fireEvent.click(screen.getByText(m.label_source()));
    fireEvent.change(screen.getByLabelText(m.import_paste()), {
      target: {
        value:
          'fecha,concepto,importe\n2026-11-10,TRASPASO,-200\n2026-11-10,RECIBO TARJETA,-200\n2026-11-10,CUOTA,-200',
      },
    });
    await screen.findByLabelText(m.match_row({ title: 'TRASPASO' }));
  }
  const submitted = () =>
    (bodies('transactions.import.$post') as { dryRun: boolean; rows: { transfer?: string; bill?: string }[] }[])
      .find((json) => !json.dryRun)
      ?.rows.map(({ transfer, bill }) => transfer ?? bill);

  it('preselects the recorded transfer, only marks the card payment, and sends each pick', async () => {
    await openPreview();
    expect(matchField('TRASPASO').value).toBe('leg:t1:from');
    expect(matchField('RECIBO TARJETA').value).toBe('');
    expect(screen.getAllByText(m.transfer_maybe())).toHaveLength(2);
    expect(screen.getByText(m.transfer_match_recorded_hint())).toBeTruthy();
    // It is no movement, so it takes neither a title nor a category.
    expect(screen.queryByLabelText(m.title_row({ title: 'TRASPASO' }))).toBeNull();

    fireEvent.change(matchField('RECIBO TARJETA'), { target: { value: 'payment:p1' } });
    expect(screen.getByText(m.transfer_match_payment_hint())).toBeTruthy();
    expect(screen.getAllByRole('status')[0]!.textContent).toBe(
      `${m.transfer_summary_recorded({ count: 1 })} ${m.transfer_summary_payments({ count: 1 })}`,
    );
    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 3 }) }));
    await waitFor(() => expect(submitted()).toEqual(['leg:t1:from', 'payment:p1', undefined]));
    await waitFor(() =>
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
        `${m.import_done({ created: 1, skipped: 0 })} ${m.import_matched({ count: 2 })}`,
      ),
    );
    expect(bodies('transactions.import.$post').filter((json) => isDryRun([{ json }])).length).toBeGreaterThan(0);
  });

  it('offers the bill and the transfer together, and books another movement when it is neither', async () => {
    await openPreview();
    const options = [...matchField('CUOTA').options].map((option) => option.textContent);
    expect(options).toEqual([
      m.bill_pays({ name: 'Netflix', day: formatDay('2026-11-10') }),
      m.transfer_match_to({ other: 'Savings', day }),
      m.match_none(),
    ]);
    fireEvent.change(matchField('CUOTA'), { target: { value: 'leg:t2:from' } });
    fireEvent.change(matchField('TRASPASO'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 3 }) }));
    await waitFor(() => expect(submitted()).toEqual([undefined, undefined, 'leg:t2:from']));
  });
});

describe('a movement that is already a transfer, in the inbox (#242)', () => {
  const row = (over: Record<string, unknown>) => ({
    type: 'expense',
    amountCents: 20000,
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
    transfers: [],
    ...over,
  });
  const group = (linkId: string, rows: unknown[]) => ({
    linkId,
    bank: linkId,
    displayName: null,
    ibanLast4: null,
    productId: linkId,
    currency: 'EUR',
    rows,
  });
  const open = (inbox: unknown) => {
    respond('bank-sync.inbox.accept.$post', { accepted: 1, settledIncomes: [], skipped: [] });
    respond('bank-sync.inbox.accept-pair.$post', { transferId: 't9' });
    respond('bank-sync.inbox.$get', inbox);
    wrap(<InboxPage />);
  };

  it('accepts a ticked row as the side it is', async () => {
    open({
      pending: 1,
      pairs: [],
      groups: [group('Openbank', [row({ id: 'a', title: 'TRASPASO', transfers: [side()] })])],
    });
    await screen.findByLabelText(m.match_row({ title: 'TRASPASO' }));
    fireEvent.click(screen.getByRole('checkbox', { name: m.inbox_select_row({ title: 'TRASPASO' }) }));
    expect(screen.getAllByRole('status')[1]!.textContent).toBe(m.transfer_summary_recorded({ count: 1 }));
    fireEvent.click(screen.getByRole('button', { name: m.inbox_accept({ count: 1 }) }));
    await waitFor(() =>
      expect(bodies('bank-sync.inbox.accept.$post')).toEqual([{ rowIds: ['a'], transfers: { a: 'leg:t1:from' } }]),
    );
  });

  const picks = { out: 'leg:t1:from', in: 'leg:t1:to' };
  const PAIR = {
    pending: 2,
    pairs: [
      {
        expenseRowId: 'out',
        incomeRowId: 'in',
        amountCents: 20000,
        currency: 'EUR',
        from: { bank: 'Openbank', ibanLast4: null },
        to: { bank: 'CaixaBank', ibanLast4: null },
        recorded: { on: '2026-11-09', from: 'Current', to: 'Savings', picks },
      },
    ],
    groups: [
      group('Openbank', [row({ id: 'out', title: 'OUT', pairRowId: 'in', transfers: [side()] })]),
      group('CaixaBank', [
        row({ id: 'in', type: 'income', title: 'IN', pairRowId: 'out', transfers: [side({ key: 'leg:t1:to' })] }),
      ]),
    ],
  };

  it('offers a pair as the transfer already recorded, and joins both rows to it', async () => {
    open(PAIR);
    const note = m.inbox_pair_recorded({ from: 'Current', to: 'Savings', day: formatDay('2026-11-09') });
    expect(await screen.findByText(note)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: m.inbox_pair_is_recorded() }));
    await waitFor(() =>
      expect(bodies('bank-sync.inbox.accept.$post')).toEqual([{ rowIds: ['out', 'in'], transfers: picks }]),
    );
    expect(bodies('bank-sync.inbox.accept-pair.$post')).toEqual([]);
  });

  it('still books the pair as another transfer when the user says so', async () => {
    open(PAIR);
    fireEvent.click(await screen.findByRole('button', { name: m.inbox_pair_another() }));
    await waitFor(() =>
      expect(bodies('bank-sync.inbox.accept-pair.$post')).toEqual([{ expenseRowId: 'out', incomeRowId: 'in' }]),
    );
  });
});
