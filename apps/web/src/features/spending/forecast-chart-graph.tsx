import { cn } from 'cn';
import { useId } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from 'recharts';
import { formatDay, formatShortDay } from '#/shared/dates';
import { axisSignificantDigits } from '#/shared/axis-digits';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { formatCompact, formatMoney } from '#/shared/money';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  useChartMotion,
  type ChartConfig,
} from '@dqfinance/ui/chart';
import { Skeleton } from '@dqfinance/ui/skeleton';
import type { Forecast, useForecast } from './spending-api';

/** One day: what the accounts held, what they are projected to hold, or both (today). */
type Point = { at: string; actual?: number; forecast?: number };

const tick = { fontSize: 11, fontFamily: 'var(--font-mono)', fill: 'var(--muted-ink)' };
const TICK_COUNT = 4;

const config = {
  actual: { label: m.forecast_actual() },
  forecast: { label: m.forecast_projected() },
} satisfies ChartConfig;

/**
 * The balance at the end of each day of the month so far in `ink`, then the projection of the next 30 days in `signal`, dashed over a hatch because it has not happened yet.
 * The line at zero says when the money runs out. The table under it is the same data for screen
 * readers, since a chart is a picture of them.
 */
export default function ForecastChartGraph({
  className,
  forecast,
}: {
  className?: string;
  forecast: ReturnType<typeof useForecast>;
}) {
  const hatchId = useId();
  const motion = useChartMotion();

  if (isLoading(forecast)) return <Skeleton className={cn('h-56 w-full', className)} aria-busy="true" />;
  if (forecast.data === undefined) return <LoadError queries={[forecast]} className={className} />;

  const data = forecast.data;
  const byDay = new Map<string, Point>();
  const pointOf = (day: string) => byDay.get(day) ?? byDay.set(day, { at: day }).get(day)!;
  for (const day of data.history) pointOf(day.day).actual = day.balance;
  for (const day of data.days) pointOf(day.day).forecast = day.balance;
  const points = [...byDay.values()];
  if (points.length === 0) return null;

  const values = points.flatMap((point) =>
    [point.actual, point.forecast].filter((value): value is number => value !== undefined),
  );
  const digits = axisSignificantDigits(values, TICK_COUNT);
  const today = points.find((point) => point.at === data.day);
  const last = points.at(-1)!;
  // Evenly apart, whatever the day: two months can share the axis, so a tick says its month too.
  const ticks = [0, 1, 2, 3].map((step) => points[Math.round((step * (points.length - 1)) / 3)]!.at);

  return (
    <div className={cn('grid gap-5', className)}>
      <LoadError queries={[forecast]} className="not-last:mb-0" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="label-mono text-muted-foreground">
          {m.forecast_title({ from: formatShortDay(data.day), to: formatShortDay(data.periodEnd) })}
        </p>
        {data.lowest && (
          <p className="label-mono text-soft">
            {m.forecast_lowest({
              day: formatDay(data.lowest.day),
              amount: formatMoney(data.lowest.balance, data.currency),
            })}
          </p>
        )}
      </div>

      <p className="text-sm text-muted-foreground">
        {data.dailyPace === null
          ? m.forecast_no_pace()
          : m.forecast_pace({ amount: formatMoney(data.dailyPace, data.currency) })}
      </p>

      <ChartContainer
        config={config}
        className="h-56 w-full"
        role="img"
        aria-label={m.forecast_aria({ from: formatDay(points[0]!.at), to: formatDay(last.at) })}
      >
        {/* On the right, room for half the amount over the last day: "-110,3 mil" is the long case. */}
        <ComposedChart data={points} accessibilityLayer={false} margin={{ left: 0, right: 28, top: 20, bottom: 0 }}>
          <defs>
            <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line-strong)" strokeWidth="1" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          {/* The labels change with the language, the currency and the amount: a fixed width cuts the long ones. */}
          <YAxis
            width="auto"
            tickCount={TICK_COUNT}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tick={tick}
            tickFormatter={(value) => formatCompact(Number(value), undefined, digits)}
          />
          <XAxis
            dataKey="at"
            ticks={ticks}
            tickFormatter={(day) => formatShortDay(String(day))}
            interval={0}
            padding={{ left: 12, right: 12 }}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tick={tick}
          />
          {/* The line at zero says when the money runs out. */}
          <ReferenceLine y={0} stroke="var(--line-strong)" />
          {today && <ReferenceLine x={today.at} stroke="var(--line-strong)" strokeDasharray="2 4" />}
          <ChartTooltip
            cursor={{ stroke: 'var(--line-strong)' }}
            content={
              <ChartTooltipContent
                labelFormatter={(day) => formatDay(String(day))}
                formatter={(value) => formatMoney(Number(value), data.currency)}
              />
            }
          />
          <Area
            dataKey="forecast"
            type="monotone"
            stroke="none"
            fill={`url(#${hatchId})`}
            {...motion}
            activeDot={false}
            tooltipType="none"
          />
          <Line
            dataKey="actual"
            type="monotone"
            stroke="var(--ink)"
            strokeWidth={1.5}
            dot={false}
            activeDot={{ r: 3, fill: 'var(--ink)', strokeWidth: 0 }}
            {...motion}
          />
          <Line
            dataKey="forecast"
            type="monotone"
            stroke="var(--signal)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            activeDot={{ r: 3, fill: 'var(--signal)', strokeWidth: 0 }}
            {...motion}
          />
          {today?.forecast !== undefined && (
            <ReferenceDot
              x={today.at}
              y={today.forecast}
              r={3}
              fill="var(--canvas)"
              stroke="var(--ink)"
              strokeWidth={1.5}
            />
          )}
          {last.forecast !== undefined && (
            <ReferenceDot
              x={last.at}
              y={last.forecast}
              r={3}
              fill="var(--canvas)"
              stroke="var(--signal)"
              strokeWidth={1.5}
              label={{
                value: formatCompact(last.forecast, undefined, digits),
                position: 'top',
                offset: 8,
                fill: 'var(--signal)',
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
              }}
            />
          )}
        </ComposedChart>
      </ChartContainer>

      <ul className="flex flex-wrap justify-end gap-x-6 gap-y-1">
        <li className="label-mono flex items-center gap-2 text-muted-foreground">
          <span aria-hidden className="h-px w-4 bg-ink" />
          {m.forecast_actual()}
        </li>
        <li className="label-mono flex items-center gap-2 text-muted-foreground">
          <span aria-hidden className="w-4 border-t border-dashed border-signal" />
          {m.forecast_projected()}
        </li>
      </ul>

      <LeftOut forecast={data} />

      {/* The table is the chart's data for screen readers. */}
      <div className="sr-only">
        <table>
          <caption>{m.forecast_table_caption()}</caption>
          <thead>
            <tr>
              <th scope="col">{m.forecast_day()}</th>
              <th scope="col">{m.forecast_balance()}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.at}>
                <th scope="row">{formatDay(point.at)}</th>
                <td>{formatMoney((point.actual ?? point.forecast)!, data.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What the line does not count and the user should know about: one line per reason. */
function LeftOut({ forecast }: { forecast: Forecast }) {
  const cardsWith = (statement: Forecast['uncountedCardPayments'][number]['statement']) =>
    forecast.uncountedCardPayments
      .filter((payment) => payment.statement === statement)
      .map(({ name, dueOn }) => `${name} (${formatShortDay(dueOn)})`)
      .join(', ');
  const missing = cardsWith('missing');
  const open = cardsWith('open');
  const late = forecast.lateIncomes.map(({ name, expectedOn }) => `${name} (${formatShortDay(expectedOn)})`).join(', ');
  const lines = [
    late && m.forecast_late_incomes({ incomes: late }),
    missing && m.forecast_uncounted_missing({ cards: missing }),
    open && m.forecast_uncounted_open({ cards: open }),
  ].filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <ul className="grid gap-1 text-sm text-muted-foreground">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
