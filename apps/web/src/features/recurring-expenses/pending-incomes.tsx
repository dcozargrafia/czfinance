import { useState } from 'react';
import {
  useArrivalCandidates,
  useArriveExpectedIncome,
  useReopenExpectedIncome,
  useSkipExpectedIncome,
  type ExpectedIncome,
} from '#/features/expected-incomes/expected-incomes-api';
import TransactionForm from '#/features/transactions/new-transaction-form';
import { formatDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { LoadError } from '#/shared/ui/load-error';
import { undoToast } from '#/shared/undo-toast';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError } from '@dqfinance/ui/field';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';

/** The incomes whose date came and nobody said what happened to them (#247). */
export const pendingIncomes = (incomes: ExpectedIncome[]) =>
  incomes.filter(({ nextOn }) => nextOn !== null && nextOn <= today());

/** Each one waits for an answer: it arrived, or it is not coming. */
export function PendingIncomes({ items }: { items: ExpectedIncome[] }) {
  return (
    <ul className={rowsClass}>
      {items.map((income) => (
        <PendingIncome key={income.id} income={income} />
      ))}
    </ul>
  );
}

function PendingIncome({ income }: { income: ExpectedIncome }) {
  const { id, name, amount, currency, nextOn } = income;
  const skip = useSkipExpectedIncome();
  const reopen = useReopenExpectedIncome();
  const day = formatDay(nextOn!);
  const late = nextOn! < today();

  const notComing = () =>
    skip.mutate(
      { id, dueOn: nextOn! },
      {
        onSuccess: ({ skippedOn }) =>
          undoToast(m.incomes_skipped({ date: formatDay(skippedOn) }), async () => {
            await reopen.mutateAsync({ id, dueOn: skippedOn });
            return m.toast_recurring_undone();
          }),
      },
    );

  return (
    <li className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink sm:type-heading-sm">
          {name}
          {late && <Status kind="warning">{m.incomes_late()}</Status>}
        </p>
        <p className="label-mono text-muted-foreground">
          {late ? m.incomes_expected_on({ date: day }) : `${m.incomes_arrives()} ${day}`} /{' '}
          {formatMoney(amount, currency)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <IncomeArrived income={income} variant="outline" />
        <Button
          variant="ghost"
          disabled={skip.isPending}
          aria-label={m.incomes_not_coming_for({ name })}
          onClick={notComing}
        >
          {m.incomes_not_coming()}
        </Button>
      </div>
      <FieldError className="sm:col-span-2">{skip.error?.message}</FieldError>
    </li>
  );
}

/** Says that the income of the first date that waits arrived: one already recorded, or a new one. */
export function IncomeArrived({
  income,
  ...button
}: { income: ExpectedIncome } & Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <DialogPanel
      trigger={
        <Button {...button} aria-label={m.incomes_arrived_for({ name: income.name })}>
          {m.incomes_arrived()}
        </Button>
      }
      title={m.incomes_arrived_for({ name: income.name })}
    >
      {(close) => <ArrivalChoice income={income} close={close} />}
    </DialogPanel>
  );
}

function ArrivalChoice({ income: openedOn, close }: { income: ExpectedIncome; close: () => void }) {
  // The list can refresh behind the dialog; the answer is about the date the user saw.
  const [income] = useState(openedOn);
  const [recording, setRecording] = useState(false);
  const candidates = useArrivalCandidates(income);
  const arrive = useArriveExpectedIncome();

  if (candidates.isLoading) return <ListSkeleton rows={2} />;
  if (candidates.data === undefined) return <LoadError queries={[candidates]} />;
  if (recording || candidates.data.length === 0)
    return (
      <TransactionForm
        close={close}
        fixedType="income"
        expected={{ id: income.id, dueOn: income.nextOn!, amount: income.amount, currency: income.currency }}
      />
    );
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{m.incomes_arrived_pick()}</p>
      <ul className={rowsClass}>
        {candidates.data.map((candidate) => (
          <li key={candidate.id} className="flex items-center gap-3 py-3">
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="truncate text-ink">{candidate.title ?? m.label_income()}</span>
              <span className="label-mono text-muted-foreground tabular-nums">
                {formatDay(candidate.day)} / {formatMoney(candidate.amount, candidate.currency)}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={arrive.isPending}
              aria-label={`${m.incomes_arrived_this()}: ${candidate.title ?? formatDay(candidate.day)}`}
              onClick={() =>
                arrive.mutate(
                  { id: income.id, transactionId: candidate.id, dueOn: income.nextOn! },
                  { onSuccess: close },
                )
              }
            >
              {m.incomes_arrived_this()}
            </Button>
          </li>
        ))}
      </ul>
      <FieldError>{arrive.error?.message}</FieldError>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {m.action_cancel()}
        </Button>
        <Button variant="outline" onClick={() => setRecording(true)}>
          {m.incomes_arrived_record()}
        </Button>
      </div>
    </div>
  );
}
