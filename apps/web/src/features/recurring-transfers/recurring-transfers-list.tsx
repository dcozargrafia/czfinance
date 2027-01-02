import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatDay } from '#/shared/dates';
import { formatMoney } from '#/shared/money';
import { frequencies } from '#/shared/recurring-form';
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
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { RecurringTransferForm } from './new-recurring-transfer-form';
import {
  useDeleteRecurringTransfer,
  useUndoSkipRecurringTransfer,
  type useRecurringTransfers,
} from './recurring-transfers-api';

/** The schedule of the recurring transfers: what repeats, where the money goes, and when it is next due. */
export function RecurringTransfersList({ transfers }: { transfers: ReturnType<typeof useRecurringTransfers> }) {
  const remove = useDeleteRecurringTransfer();
  const undoSkip = useUndoSkipRecurringTransfer();

  return (
    <div className="grid content-start min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>
          <Eyebrow>{m.recurring_transfers()}</Eyebrow>
        </h3>
        <DialogPanel
          trigger={
            <Button variant="outline" size="sm">
              {m.recurring_transfer_new()}
            </Button>
          }
          title={m.recurring_transfer_new()}
        >
          {(close) => <RecurringTransferForm close={close} />}
        </DialogPanel>
      </div>
      <LoadError queries={[transfers]} className="not-last:mb-0" />
      {isLoading(transfers) ? (
        <ListSkeleton rows={2} />
      ) : transfers.data === undefined ? null : transfers.data.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.recurring_transfer_empty()}</EmptyTitle>
            <EmptyDescription>{m.recurring_transfer_empty_description()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className={rowsClass}>
          {transfers.data.map((item) => (
            <PlanRow
              key={item.id}
              title={item.name}
              badges={
                <>
                  <Badge variant="secondary">
                    {frequencies.find((frequency) => frequency.value === item.frequency)?.label() ?? item.frequency}
                  </Badge>
                  {!item.active && <Status kind="off">{m.label_inactive()}</Status>}
                </>
              }
              amount={formatMoney(item.amount, item.currency)}
              detail={
                <>
                  {item.from.name} → {item.to.name}
                  {` / ${m.recurring_next_due({ date: formatDay(item.nextDueOn) })}`}
                </>
              }
              actions={
                <>
                  <DialogPanel
                    trigger={
                      <Button variant="ghost" size="sm">
                        {m.action_edit()}
                      </Button>
                    }
                    title={m.recurring_transfer_edit()}
                  >
                    {(close) => <RecurringTransferForm close={close} transfer={item} />}
                  </DialogPanel>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm" disabled={remove.isPending}>
                        {m.action_delete()}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{m.recurring_transfer_delete_title()}</AlertDialogTitle>
                        <AlertDialogDescription>{m.recurring_transfer_delete_description()}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => remove.mutate(item.id)}>
                          {m.action_delete()}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              }
            >
              {item.undoableSkip && (
                <SkippedDue
                  name={item.name}
                  skippedOn={item.undoableSkip}
                  pending={undoSkip.isPending}
                  undo={() => undoSkip.mutateAsync({ id: item.id, dueOn: item.undoableSkip! })}
                />
              )}
            </PlanRow>
          ))}
        </ul>
      )}
    </div>
  );
}
