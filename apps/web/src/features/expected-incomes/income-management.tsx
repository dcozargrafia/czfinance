import { useState } from 'react';
import { changedFields } from '#/shared/changed-fields';
import { formatDay, today } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { PlanRow } from '#/shared/ui/plan-row';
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
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import { Spinner } from '@dqfinance/ui/spinner';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Status } from '@dqfinance/ui/status';
import { toast } from 'sonner';
import {
  useCreateExpectedIncome,
  useDeleteExpectedIncome,
  useReopenExpectedIncome,
  useUpdateExpectedIncome,
  type ExpectedIncome,
  type NewExpectedIncome,
} from './expected-incomes-api';

const frequencies = [
  { value: 'weekly', label: m.frequency_weekly },
  { value: 'biweekly', label: m.frequency_biweekly },
  { value: 'monthly', label: m.frequency_monthly },
  { value: 'irregular', label: m.frequency_irregular },
] as const satisfies readonly { value: NewExpectedIncome['frequency']; label: () => string }[];

/** The label of a frequency the API stores as a plain word. */
function frequencyLabel(frequency: string) {
  return frequencies.find((option) => option.value === frequency)?.label() ?? frequency;
}

/** What the money is coming from, how much, and when the next one lands. Corrects the one in `income`. */
export function IncomeForm({ close, income: openedOn }: { close: () => void; income?: ExpectedIncome }) {
  const create = useCreateExpectedIncome();
  const update = useUpdateExpectedIncome();
  const save = openedOn ? update : create;
  // The list can refresh behind the open form; what the user changed is measured from what they saw.
  const [income] = useState(openedOn);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextOn = String(form.get('nextOn') ?? '');
    const values = {
      name: String(form.get('name')),
      amount: Number(form.get('amount')),
      frequency: String(form.get('frequency')) as NewExpectedIncome['frequency'],
    };
    const done = (message: string) => ({
      onSuccess: () => {
        close();
        toast.success(message);
      },
    });
    if (!income) {
      create.mutate({ ...values, nextOn: nextOn || undefined }, done(m.incomes_created()));
      return;
    }
    const { name, amount, frequency } = income;
    const json = changedFields({ name, amount, frequency, nextOn: income.nextOn ?? '' }, { ...values, nextOn });
    update.mutate({ id: income.id, json }, done(m.toast_recurring_updated()));
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="incomes-name">{m.incomes_name()}</FieldLabel>
          <Input id="incomes-name" name="name" defaultValue={income?.name} required maxLength={60} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="incomes-amount">
              {income ? `${m.incomes_amount()} (${income.currency})` : m.incomes_amount()}
            </FieldLabel>
            <Input
              id="incomes-amount"
              name="amount"
              defaultValue={income?.amount}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              className="tabular-nums"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="incomes-frequency">{m.incomes_frequency()}</FieldLabel>
            <Select name="frequency" defaultValue={income?.frequency ?? 'monthly'}>
              <SelectTrigger id="incomes-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {frequencies.map((frequency) => (
                  <SelectItem key={frequency.value} value={frequency.value}>
                    {frequency.label()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="incomes-next-on">{m.incomes_next_on()}</FieldLabel>
          <Input
            id="incomes-next-on"
            name="nextOn"
            type="date"
            defaultValue={income?.nextOn ?? undefined}
            required={Boolean(income?.nextOn)}
          />
        </Field>
        <FieldError>{save.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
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

/**
 * One expected income: what it is, how much, and the date that waits. `answer` is what records it, which
 * needs the movement form of a later feature.
 */
export function IncomeRow({ income, answer }: { income: ExpectedIncome; answer?: React.ReactNode }) {
  const { nextOn, lastArrival } = income;
  const late = nextOn !== null && nextOn < today();
  const reopen = useReopenExpectedIncome();
  const remove = useDeleteExpectedIncome();

  return (
    <PlanRow
      title={income.name}
      badges={
        <>
          <Badge variant="secondary">{frequencyLabel(income.frequency)}</Badge>
          {late && <Status kind="warning">{m.incomes_late()}</Status>}
        </>
      }
      amount={formatMoney(income.amount, income.currency)}
      detail={
        nextOn === null ? (
          m.incomes_no_next()
        ) : late ? (
          m.incomes_expected_on({ date: formatDay(nextOn) })
        ) : (
          <>
            {m.incomes_arrives()} <span className="text-ink">{formatDay(nextOn)}</span>
          </>
        )
      }
      actions={
        <>
          {answer}
          <DialogPanel
            trigger={
              <Button variant="ghost" size="sm">
                {m.action_edit()}
              </Button>
            }
            title={m.incomes_edit()}
          >
            {(close) => <IncomeForm close={close} income={income} />}
          </DialogPanel>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" disabled={remove.isPending}>
                {m.action_delete()}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{m.action_delete()}</AlertDialogTitle>
                <AlertDialogDescription>{m.incomes_delete_hint()}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => remove.mutate(income.id, { onSuccess: () => toast.success(m.incomes_deleted()) })}
                >
                  {m.action_delete()}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      }
    >
      {lastArrival && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {m.incomes_last_arrival({
            due: formatDay(lastArrival.dueOn),
            date: formatDay(lastArrival.day),
            amount: formatMoney(lastArrival.amount, income.currency),
          })}
          <Button
            variant="outline"
            size="sm"
            disabled={reopen.isPending}
            aria-label={m.incomes_not_this_for({ name: income.name })}
            onClick={() =>
              reopen.mutate(
                { id: income.id, dueOn: lastArrival.dueOn },
                {
                  onSuccess: () => toast.success(m.toast_recurring_undone()),
                  onError: (error) => toast.error(error.message),
                },
              )
            }
          >
            {m.incomes_not_this()}
          </Button>
        </p>
      )}
      {income.undoableSkip && (
        <SkippedDue
          name={income.name}
          skippedOn={income.undoableSkip}
          pending={reopen.isPending}
          undo={() => reopen.mutateAsync({ id: income.id, dueOn: income.undoableSkip! })}
        />
      )}
    </PlanRow>
  );
}
