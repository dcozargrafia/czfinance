import { ChevronLeft, ChevronRight } from 'lucide-react';
import { currentLocale, m } from '#/shared/i18n';
import { Button } from '#/shared/ui/button';
import { PeriodTotals } from './period-totals';

/** A calendar month `offset` months from `month` (0 = the same one, -1 = the one before), YYYY-MM. */
export function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const shifted = new Date(Date.UTC(year, monthNumber - 1 + offset, 12));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** A whole calendar month as the summary takes it: the first day up to the next month's first. */
export function monthFilters(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const next = new Date(Date.UTC(year, monthNumber, 12));
  return {
    from: `${month}-01`,
    to: `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`,
  };
}

// Intl formatters are expensive to build and the month label renders on every navigation.
const monthFormats = new Map<string, Intl.DateTimeFormat>();
function monthFormat(locale: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale}/${options.month}/${options.year ?? ''}`;
  let format = monthFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    monthFormats.set(key, format);
  }
  return format;
}

export const monthLabel = (month: string) =>
  monthFormat(currentLocale(), { month: 'long', year: 'numeric' }).format(new Date(`${month}-01T12:00`));

const shortMonthLabel = (month: string) =>
  monthFormat(currentLocale(), { month: 'short' }).format(new Date(`${month}-01T12:00`));

/** The overview's period: one month at a time, with what was spent, received and net in it. */
export function OverviewPeriod({
  month,
  currentMonth,
  onChange,
  currency,
  showNet = false,
}: {
  month: string;
  currentMonth: string;
  onChange: (month: string) => void;
  currency: string;
  showNet?: boolean;
}) {
  const previous = shiftMonth(month, -1);
  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.spending_previous_month()}
          onClick={() => onChange(previous)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <p aria-live="polite" className="label-mono min-w-0 text-center text-ink">
          {monthLabel(month)}
        </p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.spending_next_month()}
          disabled={month >= currentMonth}
          onClick={() => onChange(shiftMonth(month, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <PeriodTotals
        currency={currency}
        filters={monthFilters(month)}
        previous={{ filters: monthFilters(previous), label: shortMonthLabel(previous) }}
        showNet={showNet}
      />
    </div>
  );
}
