import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { SourceSelect } from '#/features/accounts/source-select';
import { useOpenSources } from '#/features/accounts/sources';
import { formatDay } from '#/shared/dates';
import { useRowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatSignedAmount } from '#/shared/money';
import { SelectionActions, SelectionTick } from '#/shared/ui/selection-actions';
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
import { BulkCategoryDialog, CategoryField, useCategoryPick, type CategoryRow } from './category-pick';
import { amountTone, movementLabel } from './counted-side';
import { detectColumns, mapRows, parseCsv, type ColumnMap } from './csv';
import { MatchField, MatchSummary, useMatchPick, type MatchRow } from './match-pick';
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
  const { sources } = useOpenSources();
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
    // The file only fills the description with a line too long for a title (`splitTitle`).
    fullText: previewRows[index]?.description ?? null,
  });
  const matchRows = previewRows.map(({ bills, transfers }, index): MatchRow => ({
    rowKey: String(index),
    bills,
    transfers,
  }));
  const matches = useMatchPick(matchRows, statementKey);
  const categories = useCategoryPick(statementKey);
  const categoryRow = (index: number): CategoryRow => ({
    rowKey: String(index),
    type: previewRows[index]!.type,
    suggested: previewRows[index]!.suggestedCategoryId,
    refund: rows[index]?.refund,
  });
  // The ticks only give categories: a duplicate is not imported, a bill's charge takes the bill's, and a transfer has none.
  const tickable = previewRows.flatMap((row, index) =>
    row.duplicate || matches.matchOf(String(index)) ? [] : [String(index)],
  );
  const selection = useRowSelection();
  const tableRef = useRef<HTMLElement>(null);
  const [tickedStatement, setTickedStatement] = useState(statementKey);
  if (statementKey !== tickedStatement) {
    setTickedStatement(statementKey);
    selection.finish();
  }
  const ticked = tickable.filter((key) => selection.ids.includes(key));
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
    const picked = rows.flatMap(({ refund: _fromFile, ...row }, index): ImportInput['rows'] => {
      if (previewRows[index]?.duplicate) return [];
      // A charge that is a bill takes the bill's name, and a side of a transfer is no movement.
      const match = matches.sentMatch(String(index));
      if (match) return [{ ...row, ...match }];
      // A renamed row keeps the statement's text beside its title, so it is still recognised (#131).
      const title = titles.chosenTitle(String(index), titleCandidate(index));
      const categoryId = categories.categoryOf(categoryRow(index));
      return [
        {
          ...row,
          ...(categories.isRefund(categoryRow(index)) ? { refund: true } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(title ? { title, statementTitle: row.title ?? '' } : {}),
        },
      ];
    });
    importRows.mutate(
      { source: source.ref, rows: picked, dryRun: false },
      {
        onSuccess: (result) => {
          const done = [
            m.import_done({ created: result.created, skipped: result.skipped }),
            result.joined > 0 && m.import_joined({ count: result.joined }),
            result.matched > 0 && m.import_matched({ count: result.matched }),
          ];
          toast.success(done.filter(Boolean).join(' '));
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
            <MatchSummary matches={matches.pickedMatches(matchRows.map(({ rowKey }) => rowKey))} />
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
        ) : isLoading(preview) ? (
          <ListSkeleton rows={4} />
        ) : preview.data === undefined ? (
          <LoadError queries={[preview]} />
        ) : (
          <section
            ref={tableRef}
            tabIndex={-1}
            aria-label={m.import_preview()}
            className="grid grid-cols-[minmax(0,1fr)] gap-4"
            aria-busy={preview.isFetching}
          >
            <LoadError queries={[preview]} className="not-last:mb-0" />
            {importRows.error && (
              <p role="alert" className="text-sm text-destructive">
                {importRows.error.message}
              </p>
            )}
            <Table aria-label={m.import_preview()}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-px">
                    {tickable.length > 0 && (
                      <SelectionTick
                        tickKey="all"
                        selection={selection}
                        checked={ticked.length === tickable.length}
                        onChange={() => selection.toggleAll('all', tickable)}
                        aria-label={m.import_select_all()}
                      />
                    )}
                  </TableHead>
                  <TableHead className="hidden sm:table-cell">{m.label_date()}</TableHead>
                  <TableHead>
                    {m.label_title()} / {m.label_category()}
                  </TableHead>
                  <TableHead className="text-right">{m.label_amount()}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {previewRows.map((row, index) => {
                  const key = String(index);
                  const title = row.title || row.categoryName;
                  // A charge that is a bill takes its name and category, and a transfer has none: neither field.
                  const editable = tickable.includes(key);
                  const movement = { type: row.type, refund: editable && categories.isRefund(categoryRow(index)) };
                  return (
                    <TableRow key={key} className={row.duplicate ? 'text-muted-foreground' : undefined}>
                      <TableCell className="align-baseline">
                        {editable && (
                          <SelectionTick
                            tickKey={key}
                            selection={selection}
                            checked={selection.ids.includes(key)}
                            onChange={() => selection.toggle(key)}
                            aria-label={m.inbox_select_row({ title })}
                          />
                        )}
                      </TableCell>
                      <TableCell className="hidden label-mono align-baseline whitespace-nowrap tabular-nums sm:table-cell">
                        <time dateTime={row.occurredAt}>{formatDay(row.occurredAt.slice(0, 10))}</time>
                      </TableCell>
                      {/* The title takes what the other columns leave (max-w-0 lets it shrink), so the table never scrolls. */}
                      <TableCell className="w-full max-w-0 align-baseline wrap-anywhere text-ink">
                        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                          {editable ? (
                            <TitleField
                              id={`import-title-${index}`}
                              rowKey={key}
                              row={titleCandidate(index)}
                              label={m.title_row({ title })}
                              placeholder={row.categoryName}
                              titles={titles}
                            />
                          ) : (
                            (row.description ?? title)
                          )}
                          {/* The date column drops below sm: it goes under the title, as in the inbox. */}
                          <span className="flex flex-wrap items-center gap-2 empty:hidden">
                            <time dateTime={row.occurredAt} className="label-mono text-muted-foreground sm:hidden">
                              {formatDay(row.occurredAt.slice(0, 10))}
                            </time>
                            {row.duplicate && <Badge variant="outline">{m.import_duplicate()}</Badge>}
                            {row.possibleDuplicate && <Badge variant="outline">{m.import_possible_duplicate()}</Badge>}
                          </span>
                          <MatchField
                            id={`import-match-${index}`}
                            row={matchRows[index]!}
                            type={row.type}
                            title={title}
                            amount={row.amount}
                            currency={source.currency}
                            picks={matches}
                          />
                          {editable && (
                            <CategoryField
                              id={`import-category-${index}`}
                              row={categoryRow(index)}
                              title={title}
                              categories={categories}
                            />
                          )}
                        </div>
                      </TableCell>
                      <TableCell
                        className={`text-right align-baseline font-medium whitespace-nowrap tabular-nums ${amountTone(movement)}`}
                      >
                        <span className="sr-only">{movementLabel(movement)}: </span>
                        {formatSignedAmount(row.type, row.amount, source.currency)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">
              {skipped > 0 && <span>{m.import_rows_skipped({ count: skipped })} </span>}
              {duplicates > 0 && <span>{m.import_duplicates({ count: duplicates })} </span>}
              {possible > 0 && <span>{m.import_possible_duplicates({ count: possible })}</span>}
            </p>
          </section>
        )}
      </Section>
      <SelectionActions selection={selection} count={ticked.length} listRef={tableRef}>
        <BulkCategoryDialog
          kinds={ticked.map((key) => categories.sideOf(categoryRow(Number(key))))}
          onApply={(chosen, close) => {
            categories.assignBulk(
              ticked.map((key) => categoryRow(Number(key))),
              chosen,
            );
            close();
            selection.clear();
          }}
        />
      </SelectionActions>
    </Sections>
  );
}
