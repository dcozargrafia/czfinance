import { useEffect, type RefObject } from 'react';
import { m } from '#/shared/i18n';
import { ExplainedAction, SelectionActions, SelectionMore } from '#/shared/ui/selection-actions';
import { Button } from '@dqfinance/ui/button';
import { BulkCategoryDialog } from './category-pick';
import { ConvertToTransferDialog } from './convert-to-transfer-dialog';
import { countedSide } from './counted-side';
import { mergeProblem, type MergeProblem } from './convertible';
import { useSetTransactionsCategory, useSetTransactionsExcluded, type Transaction } from './transactions-api';
import type { SelectionMode } from './use-selection-mode';

/** Why "Merge into a transfer" is still off: the rule the two ticked rows miss. */
const mergeProblems: Record<MergeProblem, () => string> = {
  count: m.transactions_merge_pick_two,
  card_purchase: m.error_transaction_card_charge_not_convertible,
  not_convertible: m.transactions_merge_not_convertible,
  types: m.transactions_merge_types,
  amount: m.transactions_merge_amount,
  currency: m.transactions_merge_currency,
};

/**
 * What the ticked movements can become: one transfer (S1d), movements of another category (#175), or
 * ones that do not count (S6). An action leaves the mode once it is saved; a refused one keeps the ticks.
 */
export function TransactionsSelection({
  mode,
  picked,
  listRef,
}: {
  mode: SelectionMode;
  picked: Transaction[];
  listRef: RefObject<HTMLElement | null>;
}) {
  const setExcluded = useSetTransactionsExcluded();
  const setCategory = useSetTransactionsCategory();
  const { active } = mode;
  const { reset: resetExcluded } = setExcluded;
  const { reset: resetCategory } = setCategory;
  useEffect(() => {
    if (active) return;
    // The next time starts with no error of this one, and an answer still to come does not end it.
    resetExcluded();
    resetCategory();
  }, [active, resetExcluded, resetCategory]);
  const isEmpty = picked.length === 0;
  const problem = mergeProblem(picked);
  // A transfer's fee and FX difference belong to it, so their category is not the user's to change.
  const own = picked.filter((transaction) => !transaction.transferId);
  const idsWhere = (excluded: boolean) =>
    picked.filter((transaction) => transaction.excluded === excluded).map((transaction) => transaction.id);

  /** Marks the ticked movements that are not there yet; nothing when they all are. */
  const exclusionButton = (excluded: boolean) => {
    const ids = idsWhere(!excluded);
    // With nothing ticked the bar already has its buttons, off, so it does not change as the first tick comes.
    return ids.length === 0 && !(isEmpty && excluded) ? null : (
      <Button
        variant="outline"
        className="max-lg:flex-1 max-lg:px-3"
        disabled={isEmpty || setExcluded.isPending}
        onClick={() => setExcluded.mutate({ ids, excluded }, { onSuccess: mode.exit })}
      >
        {excluded ? m.transactions_excluded_action() : m.transactions_included_action()}
      </Button>
    );
  };
  // Both apply only to a mixed selection: the second waits in the sheet, so the bar keeps its room.
  const [main, second] = [exclusionButton(true), exclusionButton(false)].filter((button) => button !== null);

  return (
    <SelectionActions
      selection={mode.selection}
      count={picked.length}
      listRef={listRef}
      mode={{
        active,
        hint: m.transactions_selecting(),
        ended: mode.hasEnded ? m.transactions_select_ended() : undefined,
        onCancel: mode.exit,
      }}
      error={setExcluded.error?.message}
    >
      <SelectionMore disabled={isEmpty}>
        {picked[0] && (
          <ExplainedAction reason={problem ? mergeProblems[problem]() : undefined}>
            {(describedBy) => (
              <ConvertToTransferDialog
                transaction={picked[0]!}
                counterpart={picked[1]}
                onConverted={mode.finish}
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
        disabled={isEmpty}
        kinds={own.map(countedSide)}
        note={own.length < picked.length ? m.category_change_transfer() : undefined}
        isPending={setCategory.isPending}
        error={setCategory.error?.message}
        onApply={(chosen, close) =>
          setCategory.mutate(
            { ids: own.map((transaction) => transaction.id), ...chosen },
            {
              onSuccess: () => {
                close();
                mode.exit();
              },
            },
          )
        }
      />
      {main}
    </SelectionActions>
  );
}
