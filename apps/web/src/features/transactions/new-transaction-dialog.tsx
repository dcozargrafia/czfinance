import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { m } from '#/shared/i18n';
import { DialogPanel } from '#/shared/ui/dialog-panel';
import { Skeleton } from '#/shared/ui/skeleton';

const LazyTransactionForm = lazy(() => import('./new-transaction-form'));

/** Also used by the detail dialog when editing an existing movement. */
export function TransactionForm(props: ComponentProps<typeof LazyTransactionForm>) {
  return (
    <Suspense fallback={<Skeleton className="h-24 w-full" aria-busy="true" />}>
      <LazyTransactionForm {...props} />
    </Suspense>
  );
}

export function NewTransactionDialog({
  trigger,
  defaultCounterpartyId,
}: {
  trigger: ReactNode;
  /** Preselects the contact, so a movement with someone is one click away. */
  defaultCounterpartyId?: string;
}) {
  return (
    <DialogPanel trigger={trigger} title={m.transactions_new()}>
      {(close) => <TransactionForm close={close} defaultCounterpartyId={defaultCounterpartyId} />}
    </DialogPanel>
  );
}
