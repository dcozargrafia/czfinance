import type { Category } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dqfinance/ui/alert-dialog';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { toast } from 'sonner';
import { BudgetForm } from './budget-form';
import { useDeleteBudget, type Budget, type SavedBudget } from './budgets-api';

/** Sets the first budget of a category: a given one, or one the user picks among `categories`. */
export function SetBudget({
  category,
  categories,
  currency,
  disabled,
  onSaved,
}: {
  category?: { id: string; name: string };
  categories?: Category[];
  currency: string;
  disabled?: boolean;
  onSaved?: (saved: SavedBudget) => void;
}) {
  return (
    <DialogPanel
      trigger={
        <Button variant="outline" disabled={disabled}>
          {m.budgets_new()}
        </Button>
      }
      title={m.budgets_new()}
      description={category?.name ?? m.budgets_hint()}
    >
      {(close) => (
        <BudgetForm
          category={category?.id ?? categories ?? []}
          currency={currency}
          onCancel={close}
          onSaved={(saved) => {
            close();
            onSaved?.(saved);
          }}
        />
      )}
    </DialogPanel>
  );
}

/** Changes the amount of a budget, in its own currency. */
export function ChangeBudget({ budget, name }: { budget: Budget; name: string }) {
  return (
    <DialogPanel
      trigger={<Button variant="outline">{m.budgets_change()}</Button>}
      title={m.budgets_change()}
      description={name}
    >
      {(close) => (
        <BudgetForm
          category={budget.categoryId}
          currency={budget.currency}
          amount={budget.limit}
          onCancel={close}
          onSaved={close}
        />
      )}
    </DialogPanel>
  );
}

export function RemoveBudget({ budget }: { budget: Budget }) {
  const remove = useDeleteBudget();
  // Awaited: once the budgets refresh this button is gone, and with it the callbacks of `mutate`.
  const confirm = () =>
    remove.mutateAsync(budget.id).then(
      () => toast.success(m.budgets_deleted()),
      (error: Error) => toast.error(error.message),
    );
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" disabled={remove.isPending}>
          {m.budgets_remove()}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.budgets_remove()}</AlertDialogTitle>
          <AlertDialogDescription>{m.budgets_delete_hint()}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void confirm()}>
            {m.budgets_remove()}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
