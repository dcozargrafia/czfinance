import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportPage } from '#/features/transactions/import-page';
import { m } from '#/shared/i18n';
import { calls, resetApi, respond } from '#/test/fake-api';

vi.mock('#/shared/api', () => import('#/test/fake-api'));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('#/features/accounts/sources', () => ({
  useOpenSources: () => ({
    sources: [
      {
        key: 'product:p1',
        ref: { type: 'product', id: 'p1' },
        label: 'Hucha',
        group: 'Bank',
        currency: 'EUR',
        cardKind: null,
        balance: null,
        debt: null,
      },
    ],
  }),
}));
// Radix selects need a browser; a native one carries the source the same way.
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
    options: { key: string; label: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{m.label_none()}</option>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));

const STATEMENT = 'PAGO MOVIL EN MERCADONA 802518';

const previewRow = (over: Record<string, unknown>) => ({
  type: 'expense',
  amount: 12.5,
  occurredAt: '2026-11-20',
  description: null,
  categoryId: 'other-expense',
  categoryName: 'Other expenses',
  suggestedTitle: null,
  duplicate: false,
  possibleDuplicate: false,
  bills: [],
  transfers: [],
  ...over,
});

/** A line too long for a title: `splitTitle` cuts the title and keeps the whole line as the description. */
const CUT = `RECIBO COMUNIDAD ${'CUOTA '.repeat(17)}`.trim();
const LONG_LINE = `${CUT} MANDATO 0000123456`;

const PREVIEW = {
  created: 0,
  settledIncomes: [],
  skipped: 0,
  rows: [
    previewRow({ title: STATEMENT, suggestedTitle: 'Mercadona' }),
    previewRow({ title: 'Farmacia', amount: 8, occurredAt: '2026-11-21' }),
    previewRow({ title: 'RECIBO LUZ', amount: 60, occurredAt: '2026-11-22' }),
  ],
};

const dryRunOf = (args: unknown[]) => (args[0] as { json: { dryRun: boolean } }).json.dryRun;

function renderPage() {
  respond('transactions.import.$post', PREVIEW, dryRunOf);
  respond(
    'transactions.import.$post',
    { created: 3, settledIncomes: [], skipped: 0, rows: PREVIEW.rows },
    (args) => !dryRunOf(args),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ImportPage />
    </QueryClientProvider>,
  );
}

const titleField = (title: string) => screen.getByLabelText(m.title_row({ title })) as HTMLTextAreaElement;

/** What the import posted once the dry run had answered. */
const submittedRows = () =>
  calls
    .filter((entry) => entry.path.endsWith('transactions.import.$post'))
    .map(
      (entry) =>
        (entry.args[0] as { json: { dryRun: boolean; rows: { title?: string; statementTitle?: string }[] } }).json,
    )
    .find((json) => !json.dryRun)?.rows;

describe('titles in the import preview (#131)', () => {
  beforeEach(resetApi);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('proposes the learned title, lets the user change any, and imports each row with its title', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(m.label_source()), { target: { value: 'product:p1' } });
    fireEvent.change(screen.getByLabelText(m.import_paste()), {
      target: {
        value: `fecha,concepto,importe\n2026-11-20,${STATEMENT},-12.50\n2026-11-21,Farmacia,-8.00\n2026-11-22,RECIBO LUZ,-60.00`,
      },
    });
    await screen.findByLabelText(m.title_row({ title: STATEMENT }));

    expect(titleField(STATEMENT).value).toBe('Mercadona');
    expect(screen.getByText(m.title_suggested())).toBeTruthy();
    expect(titleField('Farmacia').value).toBe('Farmacia');
    fireEvent.change(titleField('RECIBO LUZ'), { target: { value: 'Iberdrola' } });

    fireEvent.click(screen.getByRole('button', { name: m.import_submit({ count: 3 }) }));
    await waitFor(() => expect(submittedRows()).toBeTruthy());
    expect(submittedRows()?.map((row) => [row.title, row.statementTitle])).toEqual([
      ['Mercadona', STATEMENT],
      ['Farmacia', undefined],
      ['Iberdrola', 'RECIBO LUZ'],
    ]);
  });

  it('shows the whole line of the statement, with its title or with another (#248)', async () => {
    renderPage();
    respond(
      'transactions.import.$post',
      { ...PREVIEW, rows: [previewRow({ title: CUT, description: LONG_LINE })] },
      dryRunOf,
    );
    fireEvent.change(screen.getByLabelText(m.label_source()), { target: { value: 'product:p1' } });
    fireEvent.change(screen.getByLabelText(m.import_paste()), {
      target: { value: `fecha,concepto,importe\n2026-11-20,${LONG_LINE},-12.50` },
    });
    await screen.findByLabelText(m.title_row({ title: CUT }));

    // The field has the start, so only the end goes below it.
    expect(titleField(CUT).value).toBe(CUT);
    expect(screen.getByText(m.title_statement({ text: '… MANDATO 0000123456' }))).toBeTruthy();
    fireEvent.change(titleField(CUT), { target: { value: 'Comunidad' } });
    expect(screen.getByText(m.title_statement({ text: LONG_LINE }))).toBeTruthy();
  });
});
