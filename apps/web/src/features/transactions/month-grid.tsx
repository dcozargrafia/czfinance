import { useState } from 'react';
import { cn } from 'cn';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { today } from '#/shared/dates';
import { currentLocale, m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { toggleVariants } from '@dqfinance/ui/toggle-variants';
import { monthAndYear } from './installment-plan';
import { isMonthOffered, periodUpTo } from './month-period';

const NUMBERS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));

/** The twelve months of a year, with arrows to the other years that have some on offer. */
export function MonthGrid({
  chosen,
  from,
  firstDay,
  onChoose,
}: {
  chosen: string | undefined;
  from: string;
  /** The day of the first movement; undefined while it is not known. */
  firstDay: string | undefined;
  onChoose: (period: ReturnType<typeof periodUpTo>) => void;
}) {
  const thisMonth = today().slice(0, 7);
  const [year, setYear] = useState(Number((chosen ?? thisMonth).slice(0, 4)));
  const isOffered = (month: string) => isMonthOffered(month, firstDay, thisMonth);
  const shortName = new Intl.DateTimeFormat(currentLocale(), { month: 'short', timeZone: 'UTC' });

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between">
        <YearArrow
          label={m.transactions_previous_year()}
          isLast={!isOffered(`${year - 1}-12`)}
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft aria-hidden />
        </YearArrow>
        <p aria-live="polite" className="label-mono text-ink tabular-nums">
          {year}
        </p>
        <YearArrow
          label={m.transactions_next_year()}
          isLast={!isOffered(`${year + 1}-01`)}
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight aria-hidden />
        </YearArrow>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {NUMBERS.map((number) => {
          const month = `${year}-${number}`;
          const isChosen = month === chosen;
          return (
            <button
              key={number}
              type="button"
              aria-label={monthAndYear(month, currentLocale())}
              aria-pressed={isChosen}
              data-state={isChosen ? 'on' : 'off'}
              disabled={!isOffered(month)}
              className={toggleVariants({ variant: 'outline', size: 'lg' })}
              onClick={() => onChoose(periodUpTo(month, thisMonth, from))}
            >
              {shortName.format(new Date(`${month}-01T12:00Z`))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** At the last year it stays focusable: a button disabled under the keyboard would drop the focus. */
function YearArrow({
  label,
  isLast,
  onClick,
  children,
}: {
  label: string;
  isLast: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-disabled={isLast}
      className={cn(isLast && 'opacity-50')}
      onClick={isLast ? undefined : onClick}
    >
      {children}
    </Button>
  );
}
