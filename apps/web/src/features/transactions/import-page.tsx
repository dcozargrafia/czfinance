import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { SourceSelect } from '#/features/accounts/source-select';
import { useSources } from '#/features/accounts/sources';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatSignedAmount } from '#/shared/money';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { PageHeader, Section, Sections } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dqfinance/ui/table';
import { Textarea } from '@dqfinance/ui/textarea';
import { BillField, BillSummary, useBillPick } from './bill-pick';
import { detectColumns, mapRows, parseCsv, type ColumnMap } from './csv';
import { TitleField, useTitlePick, type TitleCandidate } from './title-pick';
import { useImportPreview, useImportTransactions, type ImportInput } from './transactions-api';

/** One column picker; the type column may be "None", when the sign of the amount decides. */
function ColumnField({
  id,
  label,
  headers,
  value,
  optional = false,
  onChange,
}: {
  id: string;
  label: string;
  headers: string[];
  value: number | null;
  optional?: boolean;
  onChange: (value: number | null) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value === null ? '' : String(value)}
        onValueChange={(next) => onChange(next === '' ? null : Number(next))}
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder={optional ? m.label_none() : undefined} />
        </SelectTrigger>
        <SelectContent>
          {optional && <SelectItem value="">{m.label_none()}</SelectItem>}
          {headers.map((header, index) => (
            <SelectItem key={index} value={String(index)}>
              {header || String(index + 1)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** #6: a CSV statement becomes movements, reviewed before anything is written. */
export function ImportPage() {
  const navigate = useNavigate();
  const { sources } = useSources();
  const [sourceKey, setSourceKey] = useState('');
  const [text, setText] = useState('');
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const table = useMemo(() => parseCsv(text), [text]);
  // null means untouched: the guessed map, until the user picks a column.
  const columns = map ?? detectColumns(table.headers);
  const { rows, skipped, invalidTypeRows } = useMemo(() => mapRows(table, columns), [table, columns]);
  const source = sources.find((item) => item.key === sourceKey);

  const previewInput = useMemo(
    () => (source && rows.length ? { source: source.ref, rows, dryRun: true } : null),
    [source, rows],
  );
  const preview = useImportPreview(previewInput);
  const importRows = useImportTransactions();

  const previewRows = preview.data?.rows ?? [];
  // Another statement, source or column map is another preview: the picks of the old one do not follow it.
  const statementKey = `${sourceKey}|${columns.date}|${columns.title}|${columns.amount}|${columns.type ?? ''}|${text}`;
  const titles = useTitlePick(statementKey);
  const titleCandidate = (index: number): TitleCandidate => ({
    statement: previewRows[index]?.title ?? null,
    suggested: previewRows[index]?.suggestedTitle ?? null,
  });
  const bills = useBillPick(
    previewRows.map((row, index) => ({ rowKey: String(index), bills: row.bills })),
    statementKey,
  );
  const duplicates = previewRows.filter((row) => row.duplicate).length;
  const possible = previewRows.filter((row) => row.possibleDuplicate).length;
  // Duplicates stay visible but out of the import.
  const fresh = rows.filter((_, index) => !previewRows[index]?.duplicate);
  const ready = Boolean(preview.data) && !preview.isFetching;

  /** A new statement means new columns, so the guessed map comes back. */
  function readStatement(value: string) {
    setText(value);
    setMap(null);
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setFileError(null);
    try {
      readStatement(await file.text());
    } catch {
      setFileError(m.error_generic());
    }
  }

  function submit() {
    if (!source || !fresh.length) return;
    // The title chosen in the preview rides with the row it was chosen for.
    const picked = rows.flatMap((row, index): ImportInput['rows'] => {
      if (previewRows[index]?.duplicate) return [];
      // A charge that is a bill takes the bill's name.
      const bill = bills.billOf(String(index));
      if (bill) return [{ ...row, bill }];
      // A renamed row keeps the statement's text beside its title, so it is still recognised (#131).
      const title = titles.chosenTitle(String(index), titleCandidate(index));
      return [
        {
          ...row,
          ...(title ? { title, statementTitle: row.title ?? '' } : {}),
        },
      ];
    });
    importRows.mutate(
      { source: source.ref, rows: picked, dryRun: false },
      {
        onSuccess: (result) => {
          const done = m.import_done({ created: result.created, skipped: result.skipped });
          toast.success(result.joined ? `${done} ${m.import_joined({ count: result.joined })}` : done);
          void navigate({ to: '/transactions' });
        },
      },
    );
  }

  return (
    <Sections>
      <nav aria-label={m.nav_transactions()} className="pt-6 md:pt-10">
        <Link to="/transactions" className="label-mono group inline-flex gap-2 text-muted-foreground hover:text-ink">
          <span aria-hidden className="transition-transform duration-500 group-hover:-translate-x-1">
            ←
          </span>
          {m.nav_transactions()}
        </Link>
      </nav>

      <PageHeader title={m.import_title()}>
        <p className="text-sm text-muted-foreground">{m.import_intro()}</p>
      </PageHeader>

      <Section label={m.import_statement()}>
        <FieldGroup className="max-w-2xl">
          <SourceSelect
            id="import-source"
            label={m.label_source()}
            hint={m.transactions_pick_source()}
            options={sources}
            value={sourceKey}
            onChange={setSourceKey}
          />
          <Field>
            <FieldLabel htmlFor="import-text">{m.import_paste()}</FieldLabel>
            <Textarea
              id="import-text"
              value={text}
              spellCheck={false}
              onChange={(event) => readStatement(event.target.value)}
            />
            <FieldDescription>{m.import_paste_hint()}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="import-file">{m.import_file()}</FieldLabel>
            <Input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => void chooseFile(event.target.files?.[0])}
            />
          </Field>
        </FieldGroup>
        {fileError && (
          <p role="alert" className="pt-4 text-sm text-destructive">
            {fileError}
          </p>
        )}
        <p className="max-w-2xl pt-4 text-sm text-muted-foreground">{m.import_assistant_note()}</p>
      </Section>

      {table.headers.length > 0 && (
        <Section label={m.import_columns()}>
          <FieldGroup className="max-w-2xl sm:grid sm:grid-cols-2">
            <ColumnField
              id="import-column-date"
              label={m.label_date()}
              headers={table.headers}
              value={columns.date}
              onChange={(value) => setMap({ ...columns, date: value ?? 0 })}
            />
            <ColumnField
              id="import-column-title"
              label={m.label_title()}
              headers={table.headers}
              value={columns.title}
              onChange={(value) => setMap({ ...columns, title: value ?? 0 })}
            />
            <ColumnField
              id="import-column-amount"
              label={m.label_amount()}
              headers={table.headers}
              value={columns.amount}
              onChange={(value) => setMap({ ...columns, amount: value ?? 0 })}
            />
            <ColumnField
              id="import-column-type"
              label={m.label_kind()}
              headers={table.headers}
              value={columns.type}
              optional
              onChange={(value) => setMap({ ...columns, type: value })}
            />
          </FieldGroup>
          {invalidTypeRows.length > 0 && (
            <p role="alert" className="pt-4 text-sm text-destructive">
              {m.label_kind()}: {m.error_invalid_input()} ({invalidTypeRows.join(', ')})
            </p>
          )}
          <p className="max-w-2xl pt-4 text-sm text-muted-foreground">{m.import_columns_hint()}</p>
        </Section>
      )}

      <Section
        label={m.import_preview()}
        action={
          <>
            <Button variant="outline" disabled={!ready || !fresh.length || importRows.isPending} onClick={submit}>
              {importRows.isPending && <Spinner data-icon="inline-start" />}
              {m.import_submit({ count: fresh.length })}
            </Button>
            <BillSummary bills={bills.pickedBills(previewRows.map((_, index) => String(index)))} />
          </>
        }
      >
        {!source || !rows.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.import_empty()}</EmptyTitle>
              <EmptyDescription>{m.import_intro()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : preview.isPending ? (
          <ListSkeleton rows={4} />
        ) : preview.error ? (
          <p role="alert" className="text-sm text-destructive">
            {preview.error.message}
          </p>
        ) : (
          <div className="grid gap-4" aria-busy={preview.isFetching}>
            {importRows.error && (
              <p role="alert" className="text-sm text-destructive">
                {importRows.error.message}
              </p>
            )}
            <Table aria-label={m.import_preview()}>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden sm:table-cell">{m.label_date()}</TableHead>
                  <TableHead>{m.label_title()}</TableHead>
                  <TableHead className="hidden sm:table-cell">{m.label_category()}</TableHead>
                  <TableHead className="text-right">{m.label_amount()}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {previewRows.map((row, index) => (
                  <TableRow key={index} className={row.duplicate ? 'text-muted-foreground' : undefined}>
                    <TableCell className="hidden label-mono whitespace-nowrap tabular-nums sm:table-cell">
                      <time dateTime={row.occurredAt}>{formatDay(row.occurredAt.slice(0, 10))}</time>
                    </TableCell>
                    {/* On a phone the title takes what the amount leaves (max-w-0 lets it shrink), so the table never scrolls. */}
                    <TableCell className="text-ink max-sm:w-full max-sm:max-w-0 max-sm:align-baseline max-sm:wrap-anywhere md:min-w-48">
                      <span className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:flex sm:flex-wrap sm:items-center">
                        {row.duplicate || bills.billOf(String(index)) ? (
                          row.title || row.categoryName
                        ) : (
                          <TitleField
                            id={`import-title-${index}`}
                            rowKey={String(index)}
                            row={titleCandidate(index)}
                            label={m.title_row({ title: row.title || row.categoryName })}
                            placeholder={row.categoryName}
                            titles={titles}
                          />
                        )}
                        {/* The date and category columns drop below sm: their text goes under the title, as in the inbox. */}
                        <span className="flex flex-wrap items-center gap-2 sm:contents">
                          <time dateTime={row.occurredAt} className="label-mono text-muted-foreground sm:hidden">
                            {formatDay(row.occurredAt.slice(0, 10))}
                          </time>
                          {!bills.billOf(String(index)) && (
                            <span className="label-mono text-muted-foreground sm:hidden">{row.categoryName}</span>
                          )}
                          {row.duplicate && <Badge variant="outline">{m.import_duplicate()}</Badge>}
                          {row.possibleDuplicate && <Badge variant="outline">{m.import_possible_duplicate()}</Badge>}
                        </span>
                        {row.bills.length > 0 && (
                          <BillField
                            id={`import-bill-${index}`}
                            row={{ rowKey: String(index), bills: row.bills }}
                            title={row.title || row.categoryName}
                            amount={row.amount}
                            currency={source.currency}
                            picks={bills}
                          />
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="hidden label-mono text-muted-foreground sm:table-cell">
                      {!bills.billOf(String(index)) && row.categoryName}
                    </TableCell>
                    <TableCell
                      className={
                        row.type === 'income'
                          ? 'text-right font-medium text-income tabular-nums max-sm:align-baseline max-sm:whitespace-nowrap'
                          : 'text-right font-medium tabular-nums max-sm:align-baseline max-sm:whitespace-nowrap'
                      }
                    >
                      <span className="sr-only">{row.type === 'income' ? m.label_income() : m.label_expense()}: </span>
                      {formatSignedAmount(row.type, row.amount, source.currency)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">
              {skipped > 0 && <span>{m.import_rows_skipped({ count: skipped })} </span>}
              {duplicates > 0 && <span>{m.import_duplicates({ count: duplicates })} </span>}
              {possible > 0 && <span>{m.import_possible_duplicates({ count: possible })}</span>}
            </p>
          </div>
        )}
      </Section>
    </Sections>
  );
}
