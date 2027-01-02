import type { Ref } from 'react';
import { CategorySelect } from '#/features/categories/category-select';
import { formatDay } from '#/shared/dates';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { formatSignedAmount } from '#/shared/money';
import { SelectionTick } from '#/shared/ui/selection-actions';
import { Badge } from '@dqfinance/ui/badge';
import { TitleField, type TitleCandidate, type TitlePick } from '#/features/transactions/title-pick';
import { CategoryField, useCategoryPick, type CategoryRow } from '#/features/transactions/category-pick';
import { amountTone, movementLabel } from '#/features/transactions/counted-side';
import { MatchField, type MatchPick } from '#/features/transactions/match-pick';
import type { InboxRow } from './inbox-api';

/** The visible name of a staged movement: its text, else the kind in the reader's language. */
export const titleOf = (row: InboxRow) =>
  row.title || row.description || (row.type === 'income' ? m.label_income() : m.label_expense());

/** What the title field of a row reads: the bank's text and the title learned for it (#131). */
export const titleCandidate = (row: InboxRow): TitleCandidate => ({
  statement: row.title,
  suggested: row.suggestedTitle ?? null,
  fullText: row.statementFullText,
});

/** Transfers carry no category (D3), and a row already recorded has no selector to book with. */
const categorizable = (row: InboxRow) => !row.duplicate && row.pairRowId === null && row.absorbedInto === null;

/** The ticked rows that can take a category, read from the inbox's own row map. */
export function categorizableRows(picked: { id: string }[], rows: Map<string, InboxRow>): InboxRow[] {
  return picked.flatMap((pickedRow) => {
    const row = rows.get(pickedRow.id);
    return row && categorizable(row) ? [row] : [];
  });
}

const categoryRow = (row: InboxRow): CategoryRow => ({
  rowKey: row.id,
  type: row.type,
  suggested: row.suggestedCategoryId,
});

/** The category choices of the inbox (S8), read by its rows, and the accept payload they feed (S1, S6, S9). */
export function useInboxCategories() {
  const pick = useCategoryPick();
  const categoryOf = (row: InboxRow) => pick.categoryOf(categoryRow(row));
  const assignBulk = (kind: InboxRow['type'], categoryId: string, rows: InboxRow[]) =>
    pick.assignBulk(rows.map(categoryRow), { [kind]: categoryId });
  /** What accept sends for these rows: only the rows with a chosen or suggested category. */
  const categoryIdsFor = (rows: InboxRow[]) => {
    const categoryIds: Record<string, string> = {};
    for (const row of rows) {
      const categoryId = categoryOf(row);
      if (categoryId) categoryIds[row.id] = categoryId;
    }
    return Object.keys(categoryIds).length > 0 ? categoryIds : undefined;
  };
  const isRefund = (row: InboxRow) => pick.isRefund(categoryRow(row));
  const sideOf = (row: InboxRow) => pick.sideOf(categoryRow(row));
  return { pick, categoriesOf: pick.categoriesOf, categoryOf, assignBulk, categoryIdsFor, isRefund, sideOf };
}

export type InboxCategories = ReturnType<typeof useInboxCategories>;

/** One staged movement: a tick, its title (what the bank said, renameable), the category picker, and the amount. */
export function InboxMovement({
  row,
  selection,
  categories,
  titles,
  matches,
  rowRef,
}: {
  row: InboxRow;
  selection: RowSelection;
  categories: InboxCategories;
  titles: TitlePick;
  matches: MatchPick;
  rowRef?: Ref<HTMLLIElement>;
}) {
  const title = titleOf(row);
  // A charge that is a bill takes the bill's name and category, and a transfer has none: neither field.
  const editable = categorizable(row) && !matches.matchOf(row.id);
  const movement = { type: row.type, refund: editable && categories.isRefund(row) };
  return (
    <li ref={rowRef} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4">
      <SelectionTick
        tickKey={row.id}
        selection={selection}
        checked={selection.ids.includes(row.id)}
        onChange={() => selection.toggle(row.id)}
        aria-label={m.inbox_select_row({ title })}
      />
      {/* One shrinkable column, so a long bank text wraps instead of widening the row. */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
        {editable ? (
          <TitleField
            id={`inbox-title-${row.id}`}
            rowKey={row.id}
            row={titleCandidate(row)}
            label={m.title_row({ title })}
            placeholder={title}
            titles={titles}
          />
        ) : (
          <p className="wrap-anywhere text-ink">{title}</p>
        )}
        <p className="label-mono flex flex-wrap items-center gap-2 text-muted-foreground">
          <time dateTime={row.bookedOn}>{formatDay(row.bookedOn)}</time>
          {row.duplicate && <Badge variant="outline">{m.import_duplicate()}</Badge>}
          {row.possibleDuplicate && <Badge variant="outline">{m.import_possible_duplicate()}</Badge>}
        </p>
        <MatchField
          id={`inbox-match-${row.id}`}
          row={{ rowKey: row.id, bills: row.bills, transfers: row.transfers }}
          type={row.type}
          title={title}
          amount={row.amountCents / 100}
          currency={row.currency}
          picks={matches}
        />
        {editable && (
          <div className="pt-1">
            <CategoryField
              id={`inbox-category-${row.id}`}
              row={categoryRow(row)}
              title={title}
              categories={categories.pick}
            />
          </div>
        )}
      </div>
      <p className={`text-right font-medium tabular-nums ${amountTone(movement)}`}>
        <span className="sr-only">{movementLabel(movement)}: </span>
        {formatSignedAmount(row.type, row.amountCents / 100, row.currency)}
      </p>
    </li>
  );
}

/**
 * One bulk picker per kind among the ticked rows, so an expense category never lands on income. It
 * shows the category they all have, so a choice is seen without closing the sheet.
 */
export function InboxBulkCategories({ rows, categories }: { rows: InboxRow[]; categories: InboxCategories }) {
  if (rows.length === 0) return null;
  const sharedCategory = (kind: InboxRow['type']) => {
    const chosen = new Set(
      rows.filter((row) => categories.sideOf(row) === kind).map((row) => categories.categoryOf(row)),
    );
    return chosen.size === 1 ? [...chosen][0]! : '';
  };
  return (
    <div className="grid gap-5">
      {(['expense', 'income'] as const).map((kind) =>
        rows.some((row) => categories.sideOf(row) === kind) ? (
          <div key={kind} className="grid gap-1">
            <label htmlFor={`inbox-bulk-${kind}`} className="label-mono text-muted-foreground">
              {kind === 'expense' ? m.inbox_bulk_expense_label() : m.inbox_bulk_income_label()}
            </label>
            <CategorySelect
              id={`inbox-bulk-${kind}`}
              label={kind === 'expense' ? m.inbox_bulk_expense() : m.inbox_bulk_income()}
              categories={categories.categoriesOf(kind)}
              value={sharedCategory(kind)}
              onChange={(categoryId) => categories.assignBulk(kind, categoryId, rows)}
              emptyLabel={m.inbox_bulk_pick()}
            />
          </div>
        ) : null,
      )}
    </div>
  );
}
