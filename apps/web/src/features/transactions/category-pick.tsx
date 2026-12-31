import { useState } from 'react';
import { useCategories, type Category } from '#/features/categories/categories-api';
import { CategorySelect } from '#/features/categories/category-select';
import { m } from '#/shared/i18n';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError } from '@dqfinance/ui/field';
import { Spinner } from '@dqfinance/ui/spinner';

type MovementType = Category['kind'];

/** What a row about to be booked says about its category: its kind and the learned one. */
export type CategoryRow = { rowKey: string; type: MovementType; suggested: string | null };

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

/**
 * Category choices for rows about to be booked: the inbox and the import preview (#175). A row shows
 * the category the user picked, else the learned one, else none (''), which books it under "Other".
 * `scope` works as in `useTitlePick`. A category deleted meanwhile is dropped.
 */
export function useCategoryPick(scope?: unknown) {
  const { loaded, categoriesOf } = useCategoriesByKind();
  const [state, setState] = useState<{ scope: unknown; overrides: Record<string, string> }>({
    scope,
    overrides: {},
  });
  const overrides = state.scope === scope ? state.overrides : {};
  const categoryOf = ({ rowKey, type, suggested }: CategoryRow) => {
    const id = (Object.hasOwn(overrides, rowKey) ? overrides[rowKey] : suggested) ?? '';
    return !loaded || categoriesOf(type).some((category) => category.id === id) ? id : '';
  };
  const isSuggested = (row: CategoryRow) => !Object.hasOwn(overrides, row.rowKey) && categoryOf(row) !== '';
  const assign = (picks: Record<string, string>) =>
    setState((current) => ({
      scope,
      overrides: { ...(current.scope === scope ? current.overrides : {}), ...picks },
    }));
  const setCategory = (rowKey: string, categoryId: string) => assign({ [rowKey]: categoryId });
  /** Gives each row the category chosen for its kind; a kind with none keeps what it had. */
  const assignBulk = (rows: CategoryRow[], chosen: CategoryByKind) =>
    assign(
      Object.fromEntries(
        rows.flatMap((row) => {
          const categoryId = chosen[row.type];
          return categoryId ? [[row.rowKey, categoryId]] : [];
        }),
      ),
    );
  return { categoriesOf, categoryOf, isSuggested, setCategory, assignBulk };
}

export type CategoryPick = ReturnType<typeof useCategoryPick>;

/** The category picker of one row, with its suggestion mark. */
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
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <CategorySelect
        id={id}
        label={m.inbox_category_row({ title })}
        categories={categories.categoriesOf(row.type)}
        value={categories.categoryOf(row)}
        onChange={(categoryId) => categories.setCategory(row.rowKey, categoryId)}
        emptyLabel={row.type === 'income' ? m.category_other_income() : m.category_other_expense()}
        className="max-w-72"
      />
      {categories.isSuggested(row) && <Badge variant="outline">{m.inbox_suggested()}</Badge>}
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
