import { Link } from '@tanstack/react-router';
import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney, formatSignedAmount } from '#/shared/money';
import { Badge } from '@dqfinance/ui/badge';
import type { Calendar } from './calendar-api';

export type CardPayment = Calendar['cardPayments'][number];
export type ExpectedIncome = Calendar['incomes'][number];

/** One thing a day is expected to bring: its name, its amount when known, and a line of detail. */
function PlannedRow({
  name,
  badge,
  amount,
  detail,
}: {
  name: React.ReactNode;
  badge: string;
  amount: React.ReactNode;
  detail?: string;
}) {
  return (
    <li className="grid gap-1 py-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ink">
        <span className="truncate">{name}</span>
        <Badge variant="outline">{badge}</Badge>
        <span className="ml-auto shrink-0 font-medium text-muted-foreground tabular-nums">{amount}</span>
      </div>
      {detail && <span className="label-mono truncate text-muted-foreground">{detail}</span>}
    </li>
  );
}

/** A card payment: no minus sign, because paying a card is a transfer and not an expense (design D3). */
export function CardPaymentRow({ payment }: { payment: CardPayment }) {
  const { cardId, name, currency, dueOn, remaining } = payment;
  return (
    <PlannedRow
      name={
        <Link to="/accounts/$type/$id" params={{ type: 'card', id: cardId }} className="hover:text-signal">
          {m.card_payment_pending({ card: name })}
        </Link>
      }
      badge={remaining === null ? m.card_payment_missing() : m.calendar_due()}
      amount={remaining !== null && formatMoney(remaining, currency)}
      detail={`${m.statement_due_on()} ${formatDay(dueOn)}`}
    />
  );
}

export function ExpectedIncomeRow({ income }: { income: ExpectedIncome }) {
  return (
    <PlannedRow
      name={income.name}
      badge={income.late ? m.incomes_late() : m.calendar_expected_badge()}
      amount={formatSignedAmount('income', income.amount, income.currency)}
      detail={income.late ? m.incomes_expected_on({ date: formatDay(income.expectedOn) }) : undefined}
    />
  );
}
