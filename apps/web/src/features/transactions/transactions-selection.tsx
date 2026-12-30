import type { RefObject } from 'react';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { ExplainedAction, SelectionActions, SelectionMore } from '#/shared/ui/selection-actions';
import { Button } from '@dqfinance/ui/button';
import { BulkCategoryDialog } from './category-pick';
import { ConvertToTransferDialog } from './convert-to-transfer-dialog';
import { mergeProblem, type MergeProblem } from './convertible';
import { useSetTransactionsCategory, useSetTransactionsExcluded, type Transaction } from './transactions-api';

/** Why "Merge into a transfer" is still off: the rule the two ticked rows miss. */
const mergeProblems: Record<MergeProblem, () => string> = {
  count: m.transactions_merge_pick_two,
  card_purchase: m.error_transaction_card_charge_not_convertible,
  not_convertible: m.transactions_merge_not_convertible,
  types: m.transactions_merge_types,
  amount: m.transactions_merge_amount,
  currency: m.transactions_merge_currency,
};

/** What the ticked movements can become: one transfer (S1d), movements of another category (#175), or ones that do not count (S6). */
export function TransactionsSelection({
  selection,
  picked,
  listRef,
}: {
  selection: RowSelection;
  picked: Transaction[];
  listRef: RefObject<HTMLElement | null>;
}) {
  const setExcluded = useSetTransactionsExcluded();
  const setCategory = useSetTransactionsCategory();
  const problem = mergeProblem(picked);
  // A transfer's fee and FX difference belong to it, so their category is not the user's to change.
  const own = picked.filter((transaction) => !transaction.transferId);
  const idsWhere = (excluded: boolean) =>
    picked.filter((transaction) => transaction.excluded === excluded).map((transaction) => transaction.id);

  /** Marks the ticked movements that are not there yet; nothing when they all are. */
  const exclusionButton = (excluded: boolean) => {
    const ids = idsWhere(!excluded);
    return ids.length === 0 ? null : (
      <Button
        variant="outline"
        className="max-lg:flex-1 max-lg:px-3"
        disabled={setExcluded.isPending}
        onClick={() => setExcluded.mutate({ ids, excluded }, { onSuccess: selection.clear })}
      >
        {excluded ? m.transactions_excluded_action() : m.transactions_included_action()}
      </Button>
    );
  };
  // Both apply only to a mixed selection: the second waits in the sheet, so the bar keeps its room.
  const [main, second] = [exclusionButton(true), exclusionButton(false)].filter((button) => button !== null);

  return (
    <SelectionActions selection={selection} count={picked.length} listRef={listRef} error={setExcluded.error?.message}>
      <SelectionMore>
        {picked[0] && (
          <ExplainedAction reason={problem ? mergeProblems[problem]() : undefined}>
            {(describedBy) => (
              <ConvertToTransferDialog
                transaction={picked[0]!}
                counterpart={picked[1]}
                onConverted={selection.finish}
                trigger={
                  <Button variant="outline" disabled={problem !== null} aria-describedby={describedBy}>
                    {m.transactions_merge()}
                  </Button>
                }
              />
            )}
          </ExplainedAction>
        )}
        {second}
      </SelectionMore>
      <BulkCategoryDialog
        kinds={own.map((transaction) => transaction.type)}
        note={own.length < picked.length ? m.category_change_transfer() : undefined}
        isPending={setCategory.isPending}
        error={setCategory.error?.message}
        onApply={(chosen, close) =>
          setCategory.mutate(
            { ids: own.map((transaction) => transaction.id), ...chosen },
            {
              onSuccess: () => {
                close();
                selection.clear();
              },
            },
          )
        }
      />
      {main}
    </SelectionActions>
  );
}
