import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';

/** A recurring transfer settles on its own when the real one is recorded (#242), so the message says which date went. */
export const withSettled = (
  message: string,
  settled: { name: string; dueOn: string; nextDueOn: string } | null | undefined,
) =>
  settled
    ? `${message} ${m.toast_recurring_settled({
        name: settled.name,
        day: formatDay(settled.dueOn),
        next: formatDay(settled.nextDueOn),
      })}`
    : message;
