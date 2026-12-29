import { shiftDay } from '../calendar/calendar-month.ts';

/** How long before its day a card payment starts to wait among what is pending. */
const PENDING_DAYS = 7;

/**
 * The card payments to act on now, earliest first: each from a week before its day until it is paid,
 * so a late one stays. The API already leaves out the paid ones.
 */
export function pendingCardPayments<C extends { payments: { dueOn: string }[] }>(cycles: C[], today: string) {
  const until = shiftDay(today, PENDING_DAYS);
  return cycles
    .flatMap((cycle) => cycle.payments.map((payment: C['payments'][number]) => ({ cycle, payment })))
    .filter(({ payment }) => payment.dueOn <= until)
    .sort((a, b) => a.payment.dueOn.localeCompare(b.payment.dueOn));
}
