import type { RefObject } from 'react';
import { toast } from 'sonner';
import { matchSummary, type PickedMatches } from '#/features/transactions/match-pick';
import type { RowSelection } from '#/shared/hooks/use-row-selection';
import { m } from '#/shared/i18n';
import { ExplainedAction, SelectionActions, SelectionMore } from '#/shared/ui/selection-actions';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import type { InboxRow, useAcceptPair } from './inbox-api';
import { InboxBulkCategories, type InboxCategories } from './inbox-categories';
import {
  convertProblem,
  pairProblem,
  type ConvertProblem,
  type ConvertibleRow,
  type PairProblem,
} from './inbox-conversion';
import { ConvertRowDialog } from './inbox-convert-dialog';

/** Why "Convert to a transfer" is still off: the rule the ticked rows miss. */
const convertProblems: Record<ConvertProblem, () => string> = {
  count: m.inbox_convert_pick_one,
  unmapped: m.inbox_convert_unmapped,
  duplicate: m.inbox_convert_duplicate,
};

/** Why "Pair into one transfer" is still off: the rule the two ticked rows miss (S1b). */
const pairProblems: Record<PairProblem, () => string> = {
  count: m.transactions_merge_pick_two,
  types: m.transactions_merge_types,
  amount: m.transactions_merge_amount,
  currency: m.transactions_merge_currency,
  same_account: m.inbox_pair_same_account,
  unmapped: m.inbox_convert_unmapped,
  duplicate: m.inbox_convert_duplicate,
};

type Action = { run: () => void; isPending: boolean; error: Error | null };

/** What can be done with the ticked rows: accept or dismiss them, and in the sheet the rest. */
export function InboxSelection({
  selection,
  picked,
  rows,
  categoryPicked,
  categories,
  matches,
  listRef,
  accept,
  dismiss,
  acceptPair,
}: {
  selection: RowSelection;
  picked: ConvertibleRow[];
  rows: Map<string, InboxRow>;
  /** The ticked rows that can take a category. */
  categoryPicked: InboxRow[];
  categories: InboxCategories;
  /** The recurring expenses and the transfers the ticked rows are. */
  matches: PickedMatches;
  listRef: RefObject<HTMLElement | null>;
  accept: Action;
  dismiss: Action;
  acceptPair: ReturnType<typeof useAcceptPair>;
}) {
  const count = selection.ids.length;
  const [first, second] = picked;
  const firstRow = first && rows.get(first.id);
  const convertIssue = convertProblem(picked);
  const pairIssue = pairProblem(picked);

  /** Two rows the suggestion missed become one transfer between their two accounts (S1b). */
  function onPair() {
    if (!first || !second) return;
    acceptPair.mutate(
      {
        expenseRowId: first.type === 'expense' ? first.id : second.id,
        incomeRowId: first.type === 'expense' ? second.id : first.id,
        manual: true,
      },
      {
        onSuccess: () => {
          selection.finish();
          toast.success(m.toast_inbox_pair());
        },
      },
    );
  }

  return (
    <SelectionActions
      selection={selection}
      count={count}
      listRef={listRef}
      note={matchSummary(matches)}
      error={(accept.error ?? dismiss.error)?.message}
    >
      <SelectionMore>
        <ExplainedAction reason={pairIssue ? pairProblems[pairIssue]() : undefined}>
          {(describedBy) => (
            <Button
              variant="outline"
              disabled={pairIssue !== null || acceptPair.isPending}
              aria-describedby={describedBy}
              onClick={onPair}
            >
              {m.inbox_pair_manual()}
            </Button>
          )}
        </ExplainedAction>
        {acceptPair.error && (
          <p role="alert" className="text-sm text-destructive">
            {acceptPair.error.message}
          </p>
        )}
        <ExplainedAction reason={convertIssue ? convertProblems[convertIssue]() : undefined}>
          {(describedBy) =>
            convertIssue === null && first && firstRow ? (
              <ConvertRowDialog
                row={firstRow}
                ownProductId={first.productId}
                trigger={<Button variant="outline">{m.inbox_convert()}</Button>}
                onConverted={selection.finish}
              />
            ) : (
              <Button variant="outline" disabled aria-describedby={describedBy}>
                {m.inbox_convert()}
              </Button>
            )
          }
        </ExplainedAction>
        <InboxBulkCategories rows={categoryPicked} categories={categories} />
      </SelectionMore>
      <Button
        className="max-lg:flex-1 max-lg:px-3"
        variant="outline"
        disabled={dismiss.isPending}
        onClick={dismiss.run}
      >
        {m.inbox_dismiss({ count })}
      </Button>
      <Button className="max-lg:flex-1 max-lg:px-3" disabled={accept.isPending} onClick={accept.run}>
        {accept.isPending && <Spinner data-icon="inline-start" />}
        {m.inbox_accept({ count })}
      </Button>
    </SelectionActions>
  );
}
