import { useNavigate, useSearch } from '@tanstack/react-router';
import { cn } from 'cn';
import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, CreditCard } from 'lucide-react';
import { isSettled } from '#/features/balances/partial';
import { countsInstallments } from '#/features/balances/totals';
import { ViewAll } from '#/features/balances/view-all';
import { useSettings } from '#/features/settings/settings-api';
import { ForecastChart } from '#/features/spending/forecast-chart';
import { useCategorySpending, useForecast } from '#/features/spending/spending-api';
import { sourceLabel } from '#/shared/source-label';
import { TransactionRow } from '#/features/transactions/transaction-row';
import { useTransactions } from '#/features/transactions/transactions-api';
import { formatDay, isoToDay, today, todayDate } from '#/shared/dates';
import { currentLocale, m } from '#/shared/i18n';
import { isLoading, isMissing } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatCompact, formatMoney, formatSignedAmount } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Eyebrow, PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { Status } from '@dqfinance/ui/status';
import { useCalendar, type Calendar } from './calendar-api';
import { monthGrid, monthTotals, shiftDay } from './calendar-month';
import { CardPaymentRow, ExpectedIncomeRow, type CardPayment, type ExpectedIncome } from './planned-rows';
import { revealDetail } from './reveal-detail';

type Due = Calendar['due'][number];

// Intl formatters are expensive to build and the grid renders on every month change.
const formatters = new Map<string, Intl.DateTimeFormat>();
const formatter = (options: Intl.DateTimeFormatOptions) => {
  const key = `${currentLocale()}/${JSON.stringify(options)}`;
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat(currentLocale(), options);
    formatters.set(key, cached);
  }
  return cached;
};

// 2024-01-01 is a Monday: seven days from it name the weekdays in the user's language.
const weekdays = (weekday: 'narrow' | 'short') =>
  Array.from({ length: 7 }, (_, i) => formatter({ weekday }).format(new Date(2024, 0, 1 + i)));

const monthLabel = (from: string) => formatter({ month: 'long', year: 'numeric' }).format(new Date(`${from}T12:00`));

/** A month as a grid: what was spent and received each day, and what each day is expected to bring. */
export function CalendarPage() {
  const search = useSearch({ from: '/_app/calendar' });
  const navigate = useNavigate({ from: '/calendar' });
  const offset = search.month ?? 0;
  const grid = monthGrid(offset, todayDate());
  const calendar = useCalendar({ from: grid.from, to: grid.to });
  const settings = useSettings();
  const currency = settings.data?.primaryCurrency ?? 'USD';
  const todayDay = today();
  const selected = search.day ?? (offset === 0 ? todayDay : undefined);
  const days = calendar.data?.days ?? [];
  const due = calendar.data?.due ?? [];
  const cardPayments = calendar.data?.cardPayments ?? [];
  const incomes = calendar.data?.incomes ?? [];
  const plannedOn = (day: string) => ({
    due: due.filter((item) => item.day === day),
    cardPayments: cardPayments.filter((item) => item.day === day),
    incomes: incomes.filter((item) => item.day === day),
  });

  const go = (patch: { month?: number; day?: string }) =>
    void navigate({
      to: '/calendar',
      search: (previous) => ({ ...previous, ...patch }),
      replace: true,
      resetScroll: false,
    });

  // The forecast starts today, so this month always has it. Another one shows it only when it reaches
  // that month: under any other it would read as the forecast of a month it does not cover (#249).
  const forecast = useForecast();
  const showsForecast = offset === 0 || (offset > 0 && (forecast.data?.periodEnd ?? '') >= grid.from);

  const gridRef = useRef<HTMLDivElement>(null);
  const tappedCell = useRef<HTMLElement | null>(null);
  const revealTapped = () => {
    if (tappedCell.current && gridRef.current) revealDetail(tappedCell.current, gridRef.current);
    tappedCell.current = null;
  };
  // After the detail renders, so the page is already tall enough to scroll. Only a tap leaves a cell
  // here: a day that comes from the URL, or today by default, never moves the page.
  useEffect(revealTapped, [selected]);

  const choose = (day: string, cell: HTMLElement) => {
    tappedCell.current = cell;
    // The day on screen is already rendered (today, on entering): no change will run the effect.
    if (day === selected) revealTapped();
    else go({ day });
  };

  return (
    <Sections>
      <PageHeader title={m.calendar_title()} />

      <Section
        label={monthLabel(grid.from)}
        action={
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.calendar_previous_month()}
              onClick={() => go({ month: offset - 1, day: undefined })}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.calendar_next_month()}
              onClick={() => go({ month: offset + 1, day: undefined })}
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
        }
      >
        <MonthFigures month={grid.from.slice(0, 7)} calendar={calendar} currency={currency} />

        <div aria-hidden className="mt-8 grid grid-cols-7 pb-2">
          {weekdays('short').map((name, i) => (
            <span key={name} className="label-mono text-muted-foreground">
              <span className="max-sm:hidden">{name}</span>
              <span className="sm:hidden">{weekdays('narrow')[i]}</span>
            </span>
          ))}
        </div>
        <div
          ref={gridRef}
          aria-busy={isLoading(calendar) || calendar.isPlaceholderData}
          className={cn(
            'grid grid-cols-7 border-t border-l border-line transition-opacity',
            calendar.isPlaceholderData && 'opacity-50',
          )}
        >
          {grid.cells.map((day, i) =>
            day ? (
              <DayCell
                key={day}
                day={day}
                currency={currency}
                totals={days.find((entry) => entry.day === day && entry.currency === currency)}
                planned={plannedOn(day)}
                isToday={day === todayDay}
                selected={day === selected}
                onSelect={(cell) => choose(day, cell)}
              />
            ) : (
              <div key={`pad-${i}`} aria-hidden className="border-r border-b border-line" />
            ),
          )}
        </div>
      </Section>

      {selected && <DaySection day={selected} calendar={calendar} planned={plannedOn(selected)} />}

      {showsForecast && (
        <Section label={m.calendar_forecast()}>
          <p className="mb-6 max-w-prose text-sm text-muted-foreground">{m.forecast_hint()}</p>
          <ForecastChart />
        </Section>
      )}
    </Sections>
  );
}

/** The month's spent, received and due in one currency, and why its days may not add up to the spent. */
function MonthFigures({
  month,
  calendar,
  currency,
}: {
  month: string;
  calendar: ReturnType<typeof useCalendar>;
  currency: string;
}) {
  // The month's spent comes from the spending read, not from the days: a purchase in installments
  // weighs only its month's share, and the ones of earlier months have no day here.
  const spending = useCategorySpending(month);
  const totals = monthTotals(calendar.data?.days ?? [], calendar.data?.due ?? [], currency);
  const spentBlocks = spending.data?.currencies.filter((entry) => entry.currency === currency) ?? [];
  const movedOut = [{ type: 'expense' as const, currency, amount: totals.movedOut }];
  // Both reads must be this month's own: one of each month would differ without any installment.
  const hasInstallments = isSettled(calendar) && isSettled(spending) && countsInstallments(movedOut, spentBlocks);
  const hasCardPayments = (calendar.data?.cardPayments ?? []).length > 0;

  return (
    <>
      <dl className={`${rowsClass} sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0`}>
        {[
          {
            label: m.overview_spent(),
            amount: spentBlocks[0]?.total ?? 0,
            tone: 'text-ink',
            query: spending,
          },
          {
            label: m.overview_received(),
            amount: totals.received,
            tone: totals.received > 0 ? 'text-income' : 'text-ink',
            query: calendar,
          },
          { label: m.calendar_due(), amount: totals.due, tone: 'text-muted-foreground', query: calendar },
        ].map((item) => (
          <div
            key={item.label}
            className="flex items-baseline justify-between gap-4 py-4 sm:block sm:px-5 sm:py-6 sm:first:pl-0"
          >
            <dt className="label-mono text-muted-foreground">{item.label}</dt>
            <dd
              className={cn(
                'font-medium tabular-nums transition-opacity sm:mt-3 sm:type-heading-sm',
                item.tone,
                item.query.isPlaceholderData && 'opacity-50',
                isLoading(item.query) && 'opacity-0',
              )}
            >
              {isMissing(item.query) ? '—' : formatMoney(item.amount, currency)}
            </dd>
          </div>
        ))}
      </dl>
      {hasInstallments && <p className="mt-6 text-sm text-muted-foreground">{m.calendar_installments_note()}</p>}
      {hasCardPayments && <p className="mt-6 text-sm text-muted-foreground">{m.calendar_card_payments_note()}</p>}

      <LoadError queries={[calendar, spending]} className="mt-6" />
    </>
  );
}

/** What a day is expected to bring, none of it in the ledger yet. */
type Planned = { due: Due[]; cardPayments: CardPayment[]; incomes: ExpectedIncome[] };

/** The sum of the items in one currency; the ones without an amount add nothing. */
const sumIn = <T extends { currency: string }>(items: T[], currency: string, amount: (item: T) => number | null) =>
  items.reduce((sum, item) => sum + (item.currency === currency ? (amount(item) ?? 0) : 0), 0);

function DayCell({
  day,
  currency,
  totals,
  planned: { due, cardPayments, incomes },
  isToday,
  selected,
  onSelect,
}: {
  day: string;
  currency: string;
  totals: { spent: number; received: number } | undefined;
  planned: Planned;
  isToday: boolean;
  selected: boolean;
  onSelect: (cell: HTMLElement) => void;
}) {
  const spent = totals?.spent ?? 0;
  const received = totals?.received ?? 0;
  const dueAmount = sumIn(due, currency, (item) => item.amount);
  const cardAmount = sumIn(cardPayments, currency, (item) => item.remaining);
  const incomeAmount = sumIn(incomes, currency, (item) => item.amount);
  const label = [
    formatDay(day),
    spent !== 0 && `${m.overview_spent()} ${formatMoney(spent, currency)}`,
    received > 0 && `${m.overview_received()} ${formatMoney(received, currency)}`,
    due.length > 0 && `${m.calendar_due()} ${due.length}`,
    ...cardPayments.map((item) => m.card_payment_pending({ card: item.name })),
    incomes.length > 0 && `${m.calendar_expected()} ${incomes.length}`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      onClick={(event) => onSelect(event.currentTarget)}
      className={cn(
        'flex min-h-14 flex-col items-start gap-1 border-r border-b border-line p-1.5 text-left transition-colors hover:bg-surface sm:min-h-24 sm:p-2',
        selected && 'bg-surface',
      )}
    >
      <span className={cn('label-mono', isToday ? 'text-signal' : selected ? 'text-ink' : 'text-muted-foreground')}>
        {Number(day.slice(8))}
      </span>
      {/* Mobile cells are too narrow for amounts: a dot per kind, hollow while it has not
          happened. The day below gives the figures. */}
      <span className="flex gap-1 sm:hidden">
        {spent !== 0 && <span className="size-1.5 rounded-full bg-ink" />}
        {received > 0 && <span className="size-1.5 rounded-full bg-income" />}
        {due.length + cardPayments.length > 0 && (
          <span className="size-1.5 rounded-full border border-muted-foreground" />
        )}
        {incomes.length > 0 && <span className="size-1.5 rounded-full border border-income" />}
      </span>
      {spent !== 0 && (
        // A day with more back than spent shows it with a plus, in ink: it is not income.
        <span className="label-mono text-ink tabular-nums max-sm:hidden">
          {spent < 0 ? '+' : '−'}
          {formatCompact(Math.abs(spent))}
        </span>
      )}
      {received > 0 && (
        <span className="label-mono text-income tabular-nums max-sm:hidden">+{formatCompact(received)}</span>
      )}
      {due.length > 0 && (
        <span className="label-mono text-muted-foreground tabular-nums max-sm:hidden">
          ↻{dueAmount > 0 && ` ${formatCompact(dueAmount)}`}
        </span>
      )}
      {cardPayments.length > 0 && (
        <span className="label-mono flex items-center gap-1 text-muted-foreground tabular-nums max-sm:hidden">
          <CreditCard aria-hidden className="size-3" />
          {cardAmount > 0 && formatCompact(cardAmount)}
        </span>
      )}
      {incomes.length > 0 && (
        <span className="label-mono text-muted-foreground tabular-nums max-sm:hidden">
          ↻{incomeAmount > 0 && ` +${formatCompact(incomeAmount)}`}
        </span>
      )}
    </button>
  );
}

/** One day: what is to be paid and the incomes expected, then what moved. Paired when both exist, full width otherwise. */
function DaySection({
  day,
  calendar,
  planned: { due, cardPayments, incomes },
}: {
  day: string;
  calendar: ReturnType<typeof useCalendar>;
  planned: Planned;
}) {
  // The list filters by UTC days: a day of margin each side, then keep the local day.
  const movements = useTransactions({ from: shiftDay(day, -1), to: shiftDay(day, 2), limit: 200 });
  const onDay = (movements.data ?? []).filter((transaction) => isoToDay(transaction.occurredAt) === day);
  const toPay = due.length + cardPayments.length;
  const hasPlan = toPay + incomes.length > 0;
  const both = hasPlan && onDay.length > 0;

  return (
    <Section label={formatDay(day)}>
      <LoadError queries={[movements, calendar]} />
      {isLoading(movements) ? (
        <ListSkeleton rows={3} />
      ) : !hasPlan && onDay.length === 0 ? (
        // Only two answers can say that the day has nothing.
        movements.data && calendar.data && <p className="text-sm text-muted-foreground">{m.calendar_day_empty()}</p>
      ) : (
        <div className={cn('grid gap-8', both && 'lg:grid-cols-12 lg:gap-x-12')}>
          {hasPlan && (
            <div className={cn('grid content-start min-w-0 gap-8', both && 'lg:col-span-5')}>
              {toPay > 0 && (
                <div className="grid min-w-0 gap-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h3>
                      <Eyebrow>{m.calendar_due()}</Eyebrow>
                    </h3>
                    {due.length > 0 && <ViewAll to="/recurring" />}
                  </div>
                  <ul className={rowsClass}>
                    {due.map((item) => (
                      <li key={item.id} className="grid gap-1 py-4">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-ink">
                          <span className="truncate">{item.name}</span>
                          <Status kind="pending">{m.calendar_due()}</Status>
                          <span className="ml-auto shrink-0 font-medium text-muted-foreground tabular-nums">
                            <span className="sr-only">{m.label_expense()}: </span>
                            {formatSignedAmount('expense', item.amount, item.currency)}
                          </span>
                        </div>
                        <span className="label-mono truncate text-muted-foreground">
                          {sourceLabel(item.source)} / {item.category.name}
                        </span>
                      </li>
                    ))}
                    {cardPayments.map((payment) => (
                      <CardPaymentRow key={`${payment.cardId}:${payment.closedOn}`} payment={payment} />
                    ))}
                  </ul>
                </div>
              )}
              {incomes.length > 0 && (
                <div className="grid min-w-0 gap-4">
                  <h3>
                    <Eyebrow>{m.calendar_expected()}</Eyebrow>
                  </h3>
                  <ul className={rowsClass}>
                    {incomes.map((income) => (
                      <ExpectedIncomeRow key={`${income.id}:${income.expectedOn}`} income={income} />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {onDay.length > 0 && (
            <div className={cn('grid content-start min-w-0 gap-4', both && 'lg:col-span-7')}>
              <h3>
                <Eyebrow>{m.nav_transactions()}</Eyebrow>
              </h3>
              <ul className={rowsClass}>
                {onDay.map((transaction) => (
                  <TransactionRow key={transaction.id} transaction={transaction} showDate={false} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
