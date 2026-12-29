import type { Category } from '#/features/categories/categories-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { useSetBudget, type SavedBudget } from './budgets-api';

function CategoryField({ categories }: { categories: Category[] }) {
  return (
    <Field>
      <FieldLabel htmlFor="budget-category">{m.budgets_category()}</FieldLabel>
      <Select name="categoryId" defaultValue={categories[0]?.id} required>
        <SelectTrigger id="budget-category">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {categories.map((category) => (
            <SelectItem key={category.id} value={category.id}>
              <span className="flex min-w-0 items-center gap-2">
                <CategoryMark icon={category.icon} color={category.color} />
                <span className="min-w-0 truncate">{category.name}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** What a category may spend in a month. The category is fixed, or one of `category` to choose from. */
export function BudgetForm({
  category,
  currency,
  amount,
  onCancel,
  onSaved,
}: {
  category: string | Category[];
  currency: string;
  /** What the budget is now, when it is being changed. */
  amount?: number;
  onCancel: () => void;
  onSaved: (saved: SavedBudget) => void;
}) {
  const save = useSetBudget();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const categoryId = typeof category === 'string' ? category : String(form.get('categoryId'));
    // Awaited: the refreshed budgets can take this form off the page before the callbacks of `mutate` run.
    const saved = await save
      .mutateAsync({ categoryId, amount: Number(form.get('amount')), currency })
      .catch(() => undefined); // `save.error` shows it in the form.
    if (!saved) return;
    toast.success(m.budgets_created());
    onSaved(saved);
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <FieldGroup>
        {typeof category !== 'string' && <CategoryField categories={category} />}
        <Field>
          <FieldLabel htmlFor="budget-amount">
            {m.budgets_monthly()} ({currency})
          </FieldLabel>
          <Input
            id="budget-amount"
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            defaultValue={amount}
            required
            autoFocus
            className="tabular-nums"
          />
        </Field>
        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {m.action_save()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
