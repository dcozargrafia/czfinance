import { useState } from 'react';
import { useCategories, type Category } from '#/features/categories/categories-api';
import { CategorySelect } from '#/features/categories/category-select';
import { m } from '#/shared/i18n';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { Checkbox } from '@dqfinance/ui/checkbox';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError } from '@dqfinance/ui/field';
import { Spinner } from '@dqfinance/ui/spinner';
import { countedSide } from './counted-side';

type MovementType = Category['kind'];

/**
 * What a row about to be booked says about its category: its type and the learned one. `refund` is what
 * the file says of it; nothing else ticks it but the user.
 */
export type CategoryRow = { rowKey: string; type: MovementType; suggested: string | null; refund?: boolean };

/** One category per kind, so an expense category never lands on an income. */
export type CategoryByKind = Partial<Record<MovementType, string>>;

const KINDS = ['expense', 'income'] as const;

/** The user's categories of each kind, as the pickers offer them. */
function useCategoriesByKind() {
  const { data } = useCategories();
  const all = Array.isArray(data) ? data : undefined;
  return {
    loaded: all !== undefined,
    categoriesOf: (kind: MovementType): Category[] => (all ?? []).filter((category) => category.kind === kind),
  };
}

/** What the user chose for the rows of one scope, by row key. */
type Picks = { scope: unknown; overrides: Record<string, string>; refunds: Record<string, boolean> };
const NO_PICKS: Picks = { scope: undefined, overrides: {}, refunds: {} };

/**
 * Category choices for rows about to be booked: the inbox and the import preview (#175). A row shows
 * the category the user picked, else the learned one, else none (''), which books it under "Other".
 * `scope` works as in `useTitlePick`. A category deleted meanwhile is dropped, and so is one of the other
 * kind once the row is marked as a refund, which takes an expense category.
 */
export function useCategoryPick(scope?: unknown) {
  const { loaded, categoriesOf } = useCategoriesByKind();
  const [state, setState] = useState<Picks>({ ...NO_PICKS, scope });
  const { overrides, refunds } = state.scope === scope ? state : NO_PICKS;
  const isRefund = ({ rowKey, type, refund = false }: CategoryRow) => type === 'income' && (refunds[rowKey] ?? refund);
  const sideOf = (row: CategoryRow) => countedSide({ type: row.type, refund: isRefund(row) });
  const categoryOf = (row: CategoryRow) => {
    const { rowKey, suggested } = row;
    const id = (Object.hasOwn(overrides, rowKey) ? overrides[rowKey] : suggested) ?? '';
    return !loaded || categoriesOf(sideOf(row)).some((category) => category.id === id) ? id : '';
  };
  const isSuggested = (row: CategoryRow) => !Object.hasOwn(overrides, row.rowKey) && categoryOf(row) !== '';
  /** Adds picks to the ones of this scope. */
  const patch = (change: (current: Omit<Picks, 'scope'>) => Partial<Picks>) =>
    setState((state) => {
      const { overrides, refunds } = state.scope === scope ? state : NO_PICKS;
      return { scope, overrides, refunds, ...change({ overrides, refunds }) };
    });
  const assign = (picks: Record<string, string>) =>
    patch((current) => ({ overrides: { ...current.overrides, ...picks } }));
  const setRefund = (rowKey: string, refund: boolean) =>
    patch((current) => ({ refunds: { ...current.refunds, [rowKey]: refund } }));
  const setCategory = (rowKey: string, categoryId: string) => assign({ [rowKey]: categoryId });
  /** Gives each row the category chosen for its kind; a kind with none keeps what it had. */
  const assignBulk = (rows: CategoryRow[], chosen: CategoryByKind) =>
    assign(
      Object.fromEntries(
        rows.flatMap((row) => {
          const categoryId = chosen[sideOf(row)];
          return categoryId ? [[row.rowKey, categoryId]] : [];
        }),
      ),
    );
  return { categoriesOf, categoryOf, isSuggested, setCategory, assignBulk, isRefund, sideOf, setRefund };
}

export type CategoryPick = ReturnType<typeof useCategoryPick>;

/** The category picker of one row, with its suggestion mark, and under an income whether it is a refund. */
export function CategoryField({
  id,
  row,
  title,
  categories,
}: {
  id: string;
  row: CategoryRow;
  title: string;
  categories: CategoryPick;
}) {
  const side = categories.sideOf(row);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <CategorySelect
        id={id}
        label={m.inbox_category_row({ title })}
        categories={categories.categoriesOf(side)}
        value={categories.categoryOf(row)}
        onChange={(categoryId) => categories.setCategory(row.rowKey, categoryId)}
        emptyLabel={side === 'income' ? m.category_other_income() : m.category_other_expense()}
        className="max-w-72"
      />
      {categories.isSuggested(row) && <Badge variant="outline">{m.inbox_suggested()}</Badge>}
      {row.type === 'income' && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox
            aria-label={`${m.transactions_refund_toggle()}: ${title}`}
            checked={categories.isRefund(row)}
            onChange={(event) => categories.setRefund(row.rowKey, event.target.checked)}
          />
          {m.transactions_refund_toggle()}
        </label>
      )}
    </div>
  );
}

/**
 * One category for all the ticked rows, from the bar of actions (#175): a picker per kind among
 * them. `kinds` holds only the rows that can change; `note` says why some cannot.
 */
export function BulkCategoryDialog({
  kinds,
  note,
  isPending = false,
  disabled,
  error,
  onApply,
}: {
  kinds: MovementType[];
  note?: string;
  /** Off while there is no row to change. */
  disabled?: boolean;
  isPending?: boolean;
  error?: string;
  /** Receives the way to close the dialog, for once the change is saved. */
  onApply: (chosen: CategoryByKind, close: () => void) => void;
}) {
  return (
    <DialogPanel
      title={m.category_change()}
      trigger={
        <Button variant="outline" className="max-lg:flex-1 max-lg:px-3" disabled={disabled}>
          {m.label_category()}
        </Button>
      }
    >
      {(close) => (
        <BulkCategoryForm
          kinds={kinds}
          note={note}
          isPending={isPending}
          error={error}
          onApply={(chosen) => onApply(chosen, close)}
          onCancel={close}
        />
      )}
    </DialogPanel>
  );
}

/** Mounted with the open dialog, so each opening starts with nothing chosen. */
function BulkCategoryForm({
  kinds,
  note,
  isPending,
  error,
  onApply,
  onCancel,
}: {
  kinds: MovementType[];
  note?: string;
  isPending: boolean;
  error?: string;
  onApply: (chosen: CategoryByKind) => void;
  onCancel: () => void;
}) {
  const { categoriesOf } = useCategoriesByKind();
  const [chosen, setChosen] = useState<CategoryByKind>({});
  return (
    <div className="grid gap-5">
      {KINDS.filter((kind) => kinds.includes(kind)).map((kind) => (
        <div key={kind} className="grid gap-1">
          <label htmlFor={`bulk-category-${kind}`} className="label-mono text-muted-foreground">
            {kind === 'expense' ? m.inbox_bulk_expense_label() : m.inbox_bulk_income_label()}
          </label>
          <CategorySelect
            id={`bulk-category-${kind}`}
            label={kind === 'expense' ? m.inbox_bulk_expense() : m.inbox_bulk_income()}
            categories={categoriesOf(kind)}
            value={chosen[kind] ?? ''}
            onChange={(categoryId) => setChosen((current) => ({ ...current, [kind]: categoryId || undefined }))}
            emptyLabel={m.inbox_bulk_pick()}
          />
        </div>
      ))}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <FieldError>{error}</FieldError>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {m.action_cancel()}
        </Button>
        <Button disabled={isPending || !KINDS.some((kind) => chosen[kind])} onClick={() => onApply(chosen)}>
          {isPending && <Spinner data-icon="inline-start" />}
          {m.category_change()}
        </Button>
      </div>
    </div>
  );
}
