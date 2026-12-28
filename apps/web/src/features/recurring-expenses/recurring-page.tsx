import { useLocation } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useExpectedIncomes } from '#/features/expected-incomes/expected-incomes-api';
import { IncomeRow, NewIncomeForm } from '#/features/expected-incomes/income-management';
import { ConvertRecurringExpenseDialog } from '#/features/recurring-transfers/convert-recurring-expense-dialog';
import { PendingRecurringTransfers } from '#/features/recurring-transfers/pending-recurring-transfers';
import { dueRecurringTransfers, useRecurringTransfers } from '#/features/recurring-transfers/recurring-transfers-api';
import { RecurringTransfersList } from '#/features/recurring-transfers/recurring-transfers-list';
import { formatDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { frequencies } from '#/shared/recurring-form';
import { sourceLabel } from '#/shared/source-label';
import { SkippedDue } from '#/shared/ui/skipped-due';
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
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { NewRecurringForm } from './new-recurring-form';
import { PendingRecurringExpenses } from './pending-recurring-expenses';
import {
  useDeleteRecurring,
  useRecurringExpenses,
  useSubscriptionSuggestions,
  useUndoSkipRecurring,
} from './recurring-expenses-api';
import { SubscriptionSuggestions } from './subscription-suggestions';
import { firstRecurringError } from './recurring-outcome';
import { monthlyTotal } from './monthly-total';
import { MonthlyTotalLabel } from './monthly-total-label';

export function RecurringPage() {
  const hash = useLocation({ select: (location) => location.hash });
  const incomeHeading = useRef<HTMLHeadingElement>(null);

  // The signed-in shell can mount after the router first tries to scroll to the hash.
  useEffect(() => {
    if (hash === 'expected-incomes') incomeHeading.current?.scrollIntoView();
  }, [hash]);

  const all = useRecurringExpenses(false);
  const pending = useRecurringExpenses(true);
  const suggestions = useSubscriptionSuggestions();
  const suggestionItems = suggestions.data?.length ? suggestions.data : [];
  const incomes = useExpectedIncomes();
  const transfers = useRecurringTransfers();
  const remove = useDeleteRecurring();
  const undoSkip = useUndoSkipRecurring();
  const dueTransfers = dueRecurringTransfers(transfers.data ?? [], today());
  const pendingExpenses = pending.data ?? [];
  // Nothing is due only once both lists answered and neither has anything: the transfers list has no
  // pending filter, so its empty state is the due list itself.
  const nothingDue =
    !pending.isPending && !transfers.isPending && pendingExpenses.length === 0 && dueTransfers.length === 0;

  return (
    <Sections>
      <PageHeader
        title={m.recurring_title()}
        actions={
          <DialogPanel trigger={<Button variant="outline">{m.recurring_new()}</Button>} title={m.recurring_new()}>
            {(close) => <NewRecurringForm close={close} />}
          </DialogPanel>
        }
      />

      <Section label={m.recurring_pending_title()}>
        {pending.isPending || transfers.isPending ? (
          <ListSkeleton rows={2} />
        ) : nothingDue ? (
          <p className="text-sm text-muted-foreground">{m.overview_pending_empty()}</p>
        ) : (
          <>
            {pendingExpenses.length > 0 && <PendingRecurringExpenses items={pendingExpenses} />}
            {dueTransfers.length > 0 && <PendingRecurringTransfers items={dueTransfers} />}
          </>
        )}
        {confirmOrSkipError(pending.error, all.error, transfers.error)}
      </Section>

      {(suggestions.isError || suggestionItems.length > 0) && (
        <Section label={m.recurring_suggestions_title()}>
          {suggestions.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {suggestions.error.message}
            </p>
          ) : (
            <SubscriptionSuggestions items={suggestionItems} />
          )}
        </Section>
      )}

      <Section label={m.recurring_plan()}>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-12">
          <div className="grid content-start min-w-0 gap-5 lg:col-span-7">
            <h3>
              <Eyebrow>{m.recurring_schedule()}</Eyebrow>
            </h3>
            <MonthlyTotalLabel totals={monthlyTotal(all.data ?? [])} />
            {all.isPending ? (
              <ListSkeleton rows={4} />
            ) : all.error ? (
              <p role="alert" className="text-sm text-destructive">
                {all.error.message}
              </p>
            ) : all.data.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{m.recurring_empty()}</EmptyTitle>
                  <EmptyDescription>{m.recurring_empty_description()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className={rowsClass}>
                {all.data.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="grid gap-1">
                      <p className="flex flex-wrap items-center gap-2 text-ink">
                        {item.name}
                        <Badge variant="secondary">
                          {frequencies.find((frequency) => frequency.value === item.frequency)?.label() ??
                            item.frequency}
                        </Badge>
                        {!item.active && <Badge variant="outline">{m.label_inactive()}</Badge>}
                      </p>
                      <p className="label-mono text-muted-foreground">
                        {sourceLabel(item.source)} / {item.category.name}
                        {` / ${m.recurring_next_due({ date: formatDay(item.nextDueOn) })}`}
                      </p>
                      {item.undoableSkip && (
                        <SkippedDue
                          name={item.name}
                          skippedOn={item.undoableSkip}
                          pending={undoSkip.isPending}
                          undo={() => undoSkip.mutateAsync({ id: item.id, dueOn: item.undoableSkip! })}
                        />
                      )}
                    </div>
                    <div className="ml-auto flex items-center gap-3">
                      <span className="font-medium text-ink tabular-nums">
                        {formatMoney(item.amount, item.currency)}
                      </span>
                      {/* A card payment is debt the statement already books, so it cannot become a transfer. */}
                      {item.source.type !== 'card' && <ConvertRecurringExpenseDialog item={item} />}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="sm" disabled={remove.isPending}>
                            {m.action_delete()}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{m.recurring_delete_title()}</AlertDialogTitle>
                            <AlertDialogDescription>{m.recurring_delete_description()}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
                            <AlertDialogAction variant="destructive" onClick={() => remove.mutate(item.id)}>
                              {m.action_delete()}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <RecurringTransfersList
              items={transfers.data ?? []}
              isPending={transfers.isPending}
              error={transfers.error}
            />
          </div>

          <div className="grid content-start min-w-0 gap-5 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id="expected-incomes" ref={incomeHeading} className="scroll-mt-20">
                <Eyebrow>{m.recurring_incomes()}</Eyebrow>
              </h3>
              <DialogPanel
                trigger={
                  <Button variant="outline" size="sm">
                    {m.incomes_new()}
                  </Button>
                }
                title={m.incomes_new()}
              >
                {(close) => <NewIncomeForm close={close} />}
              </DialogPanel>
            </div>
            <MonthlyTotalLabel totals={monthlyTotal(incomes.data ?? [])} />
            {incomes.isPending ? (
              <ListSkeleton rows={3} />
            ) : incomes.error ? (
              <p role="alert" className="text-sm text-destructive">
                {incomes.error.message}
              </p>
            ) : incomes.data.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{m.incomes_empty()}</EmptyTitle>
                  <EmptyDescription>{m.incomes_empty_description()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className={rowsClass}>
                {incomes.data.map((income) => (
                  <IncomeRow key={income.id} income={income} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>
    </Sections>
  );
}

function confirmOrSkipError(...errors: (Error | null)[]) {
  const error = firstRecurringError(...errors);
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {error.message}
    </p>
  );
}
