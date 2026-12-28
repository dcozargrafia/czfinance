import { useState } from 'react';
import { useCategories, type Category } from '#/features/categories/categories-api';
import { CategorySelect } from '#/features/categories/category-select';
import { formatDay } from '#/shared/dates';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { formatSignedAmount } from '#/shared/money';
import { SelectionTick } from '#/shared/ui/selection-actions';
import { Badge } from '@dqfinance/ui/badge';
import { TitleField, type TitleCandidate, type TitlePick } from '#/features/transactions/title-pick';
import { BillField, type BillPick } from '#/features/transactions/bill-pick';
import type { InboxRow } from './inbox-api';

/** The visible name of a staged movement: its text, else the kind in the reader's language. */
export const titleOf = (row: InboxRow) =>
  row.title || row.description || (row.type === 'income' ? m.label_income() : m.label_expense());

/** What the title field of a row reads: the bank's text and the title learned for it (#131). */
export const titleCandidate = (row: InboxRow): TitleCandidate => ({
  statement: row.title,
  suggested: row.suggestedTitle ?? null,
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

/**
 * Category choices for the inbox: the user's categories by kind, the screen-only override per row
 * (S8), the per-row and bulk writes, and the accept payload they feed (S1, S6, S9).
 */
export function useInboxCategories() {
  const query = useCategories();
  // Category choices live only on screen (S8): absent means the row still shows its suggestion.
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const allCategories = Array.isArray(query.data) ? query.data : [];
  const categoriesOf = (kind: InboxRow['type']): Category[] =>
    allCategories.filter((category) => category.kind === kind);
  const categoryOf = (row: InboxRow) =>
    Object.hasOwn(overrides, row.id) ? overrides[row.id]! : (row.suggestedCategoryId ?? '');
  const isSuggested = (row: InboxRow) => row.suggestedCategoryId !== null && !Object.hasOwn(overrides, row.id);
  const setCategory = (rowId: string, categoryId: string) =>
    setOverrides((current) => ({ ...current, [rowId]: categoryId }));
  const assignBulk = (kind: InboxRow['type'], categoryId: string, rows: InboxRow[]) => {
    if (!categoryId) return;
    setOverrides((current) => {
      const next = { ...current };
      for (const row of rows) if (row.type === kind) next[row.id] = categoryId;
      return next;
    });
  };
  /** What accept sends for these rows: only the rows with a chosen or suggested category. */
  const categoryIdsFor = (rows: InboxRow[]) => {
    const categoryIds: Record<string, string> = {};
    for (const row of rows) {
      const categoryId = categoryOf(row);
      if (categoryId) categoryIds[row.id] = categoryId;
    }
    return Object.keys(categoryIds).length > 0 ? categoryIds : undefined;
  };
  return { categoriesOf, categoryOf, isSuggested, setCategory, assignBulk, categoryIdsFor };
}

export type InboxCategories = ReturnType<typeof useInboxCategories>;

/** One staged movement: a tick, its title (what the bank said, renameable), the category picker, and the amount. */
export function InboxMovement({
  row,
  selection,
  categories,
  titles,
  bills,
}: {
  row: InboxRow;
  selection: RowSelection;
  categories: InboxCategories;
  titles: TitlePick;
  bills: BillPick;
}) {
  const title = titleOf(row);
  // A charge that is a bill takes the bill's name and category, so it has neither field.
  const editable = categorizable(row) && !bills.billOf(row.id);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4">
      <SelectionTick
        tickKey={row.id}
        selection={selection}
        checked={selection.ids.includes(row.id)}
        onChange={() => selection.toggle(row.id)}
        aria-label={m.inbox_select_row({ title })}
      />
      {/* One shrinkable column, so a long bank text truncates instead of widening the row. */}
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
          <p className="text-ink">{title}</p>
        )}
        <p className="label-mono flex flex-wrap items-center gap-2 text-muted-foreground">
          <time dateTime={row.bookedOn}>{formatDay(row.bookedOn)}</time>
          {row.duplicate && <Badge variant="outline">{m.import_duplicate()}</Badge>}
          {row.possibleDuplicate && <Badge variant="outline">{m.import_possible_duplicate()}</Badge>}
        </p>
        {row.bills.length > 0 && (
          <BillField
            id={`inbox-bill-${row.id}`}
            row={{ rowKey: row.id, bills: row.bills }}
            title={title}
            amount={row.amountCents / 100}
            currency={row.currency}
            picks={bills}
          />
        )}
        {editable && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <CategorySelect
              id={`inbox-category-${row.id}`}
              label={m.inbox_category_row({ title })}
              categories={categories.categoriesOf(row.type)}
              value={categories.categoryOf(row)}
              onChange={(categoryId) => categories.setCategory(row.id, categoryId)}
              emptyLabel={row.type === 'income' ? m.category_other_income() : m.category_other_expense()}
              className="max-w-72"
            />
            {categories.isSuggested(row) && <Badge variant="outline">{m.inbox_suggested()}</Badge>}
          </div>
        )}
      </div>
      <p
        className={
          row.type === 'income'
            ? 'text-right font-medium text-income tabular-nums'
            : 'text-right font-medium tabular-nums'
        }
      >
        <span className="sr-only">{row.type === 'income' ? m.label_income() : m.label_expense()}: </span>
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
    const chosen = new Set(rows.filter((row) => row.type === kind).map((row) => categories.categoryOf(row)));
    return chosen.size === 1 ? [...chosen][0]! : '';
  };
  return (
    <div className="grid gap-5">
      {(['expense', 'income'] as const).map((kind) =>
        rows.some((row) => row.type === kind) ? (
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
