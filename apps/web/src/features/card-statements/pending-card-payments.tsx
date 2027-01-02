import { NewTransferDialog } from '#/features/transfers/new-transfer-dialog';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { CardStatementDialog } from './card-statement-dialog';
import type { CardCycle } from './card-statements-api';

type PendingPayment = { cycle: CardCycle; payment: CardCycle['payments'][number] };

/**
 * The credit card payments that wait for the user (design D16). Paying one is a transfer to the card,
 * and a missing statement is recorded first: both open the dialogs that already do it.
 */
export function PendingCardPayments({ items }: { items: PendingPayment[] }) {
  return (
    <ul className={rowsClass}>
      {items.map(({ cycle, payment }) => (
        <li
          key={`${cycle.id}:${payment.closedOn}`}
          className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        >
          <div className="grid gap-1">
            <p className="text-ink sm:type-heading-sm">{m.card_payment_pending({ card: cycle.name })}</p>
            <p className="label-mono text-muted-foreground">
              {formatDay(payment.dueOn)} /{' '}
              {payment.remaining === null ? (
                <Status kind="warning">{m.card_payment_missing()}</Status>
              ) : (
                formatMoney(payment.remaining, cycle.currency)
              )}
            </p>
          </div>
          <div>
            {payment.remaining === null ? (
              <CardStatementDialog
                cardId={cycle.id}
                cardName={cycle.name}
                closedOn={payment.closedOn}
                dueOn={payment.dueOn}
                trigger={<Button variant="outline">{m.statement_record()}</Button>}
              />
            ) : (
              <NewTransferDialog
                defaultTo={{ type: 'card', id: cycle.id }}
                owed={{ amount: payment.remaining, currency: cycle.currency }}
                trigger={<Button variant="outline">{m.card_payment_pay()}</Button>}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
