import { useRef, type ReactNode } from 'react';
import { CalendarSearch } from 'lucide-react';
import { formatDay } from '#/shared/dates';
import { currentLocale, m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { monthAndYear } from './installment-plan';
import { MonthGrid } from './month-grid';
import { monthEndingOn } from './month-period';
import { useFirstTransactionDay } from './transactions-api';

type Period = { from?: string; to?: string };

/** What the list leaves out at its newest end. A month reads as such only when nothing cuts its start. */
function endLabel(from: string, to: string) {
  const month = from ? undefined : monthEndingOn(to);
  return month
    ? m.transactions_month_and_earlier({ month: monthAndYear(month, currentLocale()) })
    : m.transactions_up_to({ day: formatDay(to) });
}

/**
 * The row above the movements: the way to an old month, and the one back to the newest. A month is only
 * a short way to write the end date, so a date typed in the filters reads the same here. `action` keeps
 * its place at the right, whatever the rest says.
 */
export function MonthJump({
  from,
  to,
  onGo,
  action,
}: {
  from: string;
  to: string;
  onGo: (period: Period) => void;
  action?: ReactNode;
}) {
  const { data: firstDay } = useFirstTransactionDay();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const seeNewest = () => {
    // The button goes with the date, and the focus would go with it.
    triggerRef.current?.focus({ preventScroll: true });
    onGo({ to: undefined });
  };

  return (
    <div className="flex items-start gap-3 pb-5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        {/* Null is nobody's first day: there is no movement to go to. */}
        {(firstDay !== null || to) && (
          <DialogPanel
            title={m.transactions_go_to_month()}
            trigger={
              <Button ref={triggerRef} variant="outline" size="sm" className={touchClass}>
                <CalendarSearch aria-hidden />
                {m.transactions_go_to_month()}
              </Button>
            }
          >
            {(close) => (
              <MonthGrid
                chosen={monthEndingOn(to)}
                from={from}
                firstDay={firstDay ?? undefined}
                onChoose={(period) => {
                  close();
                  onGo(period);
                }}
              />
            )}
          </DialogPanel>
        )}
        {to && (
          <Button variant="ghost" size="sm" className={touchClass} onClick={seeNewest}>
            {m.transactions_see_newest()}
          </Button>
        )}
        <p role="status" className={to ? 'text-sm text-ink first-letter:uppercase max-lg:basis-full' : 'sr-only'}>
          {to ? endLabel(from, to) : m.transactions_newest_first()}
        </p>
      </div>
      {action}
    </div>
  );
}

/** A low button keeps the row low; what a finger can hit is still 44px. */
export const touchClass = 'relative after:absolute after:inset-x-0 after:-inset-y-1';
