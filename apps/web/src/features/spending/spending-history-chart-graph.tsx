import { useId } from 'react';
import {
  Bar,
  BarChart,
  LabelList,
  Rectangle,
  ReferenceLine,
  XAxis,
  YAxis,
  type BarShapeProps,
  type LabelProps,
} from 'recharts';
import { currentLocale, m } from '#/shared/i18n';
import { formatCompact, formatMoney } from '#/shared/money';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  useChartMotion,
  type ChartConfig,
} from '@dqfinance/ui/chart';
import type { SpendingFigures } from './spending-api';
import { columnMonth, longMonth, shortMonth } from './spending-months';

export type SpendingHistoryChartProps = {
  title: string;
  currency: string;
  /** The current month, which has not ended. */
  month: string;
  /** The complete months before it, newest first, in the order of `figures.earlierAmounts`. */
  earlierMonths: string[];
  figures: SpendingFigures;
  /** What a category may spend in a month; the total never has one. */
  budget?: number;
  /** Says the average in words under the title, where no figures follow the chart. */
  hasSummary?: boolean;
};

/** Past this many bars the amounts above them collide on a phone, so only the current month keeps its own. */
const LABELLED_BARS = 7;

/** The amount over a bar, or under one of a month with more back than spent. Its canvas outline keeps it readable where the average line crosses it. */
function BarLabel({ x, y, width, height, value, fontSize, textAnchor }: LabelProps) {
  if (value === undefined || value === null) return null;
  return (
    <text
      x={textAnchor === 'start' ? Number(x) : Number(x) + Number(width) / 2}
      y={Number(height) < 0 ? Number(y) + 16 : Number(y) - 7}
      textAnchor={textAnchor}
      fontSize={fontSize}
      fontFamily="var(--font-mono)"
      fill="var(--ink)"
      stroke="var(--canvas)"
      strokeWidth={5}
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      {String(value)}
    </text>
  );
}

/**
 * One bar per month, oldest first, with the average as a dashed line across them and the budget
 * as a solid one. The current month is hatched because it has not ended. The table under it is the same data for screen readers, since
 * a chart is a picture of them. Recharts lives here only (see `spending-history-chart.tsx`).
 */
export default function SpendingHistoryChartGraph({
  title,
  currency,
  month,
  earlierMonths,
  figures,
  budget,
  hasSummary = false,
}: SpendingHistoryChartProps) {
  const hatchId = useId();
  const motion = useChartMotion();
  const locale = currentLocale();
  const columnLabel = (at: string) =>
    at === month ? m.spending_month_so_far({ month: shortMonth(at, locale) }) : columnMonth(at, month, locale);

  const dense = earlierMonths.length >= LABELLED_BARS;
  const fontSize = dense ? 10 : 11;

  const points = [
    ...earlierMonths.map((at, index) => ({ month: at, amount: figures.earlierAmounts[index] ?? 0 })).reverse(),
    { month, amount: figures.amount },
  ].map((point) => ({
    ...point,
    label: !dense || point.month === month ? formatCompact(point.amount, locale) : undefined,
  }));

  const figuresDrawn = [...points.map((point) => point.amount), figures.average ?? 0, budget ?? 0];
  const hasNegative = Math.min(...figuresDrawn) < 0;

  const config = { amount: { label: m.label_expense() } } satisfies ChartConfig;

  return (
    <div className="grid gap-4">
      <div className="grid gap-1" aria-live="polite" aria-atomic="true">
        <h3 className="type-heading-sm font-medium break-words text-ink">{title}</h3>
        {hasSummary ? (
          <p className="text-sm text-muted-foreground tabular-nums">
            {figures.average === null
              ? m.spending_no_average()
              : m.spending_average_of({
                  count: earlierMonths.length,
                  amount: formatMoney(figures.average, currency),
                })}{' '}
            {m.spending_month_unfinished({ month: longMonth(month, locale) })}
          </p>
        ) : (
          // Read with the name when a row is chosen: the focus stays on the row, below all this.
          <p className="sr-only">{m.spending_chosen()}</p>
        )}
      </div>

      <ChartContainer
        config={config}
        className="h-56 w-full"
        role="img"
        aria-label={m.spending_chart_aria({ name: title, currency })}
      >
        {/* Among thin bars the last amount starts at its bar and runs into this margin, clear of the bar before. */}
        <BarChart
          data={points}
          accessibilityLayer={false}
          margin={{ left: 0, right: dense ? 24 : 0, top: 20, bottom: 0 }}
        >
          <defs>
            <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="1.5" y1="0" x2="1.5" y2="6" stroke="var(--ink)" strokeWidth="2.5" />
            </pattern>
          </defs>
          {/* Hidden: the amounts over the bars and the lines give the scale. */}
          {/* Never an empty scale: with only zeros Recharts would float them in the middle. */}
          <YAxis
            hide
            domain={[Math.min(0, ...figuresDrawn), Math.max(0, ...figuresDrawn) || (hasNegative ? 0 : 1)]}
            // Room for the amount under a negative bar, clear of the months.
            padding={{ bottom: hasNegative ? 20 : 0 }}
          />
          <XAxis
            dataKey="month"
            interval="preserveEnd"
            minTickGap={2}
            tickLine={false}
            axisLine={!hasNegative && { stroke: 'var(--line-strong)' }}
            tickMargin={8}
            tick={{ fontSize, fontFamily: 'var(--font-mono)', fill: 'var(--muted-ink)' }}
            tickFormatter={(value) => shortMonth(String(value), locale)}
          />
          <ChartTooltip
            cursor={{ fill: 'var(--surface)' }}
            content={
              <ChartTooltipContent
                hideIndicator
                labelFormatter={(_, payload) => columnLabel(String(payload[0]?.payload?.month ?? month))}
                formatter={(value) => formatMoney(Number(value), currency)}
              />
            }
          />
          <Bar
            dataKey="amount"
            maxBarSize={32}
            shape={({ payload, ...bar }: BarShapeProps) =>
              (payload as { month: string }).month === month ? (
                <Rectangle {...bar} fill={`url(#${hatchId})`} stroke="var(--ink)" strokeWidth={1} />
              ) : (
                <Rectangle {...bar} fill="var(--ink)" />
              )
            }
            {...motion}
          >
            <LabelList dataKey="label" content={BarLabel} fontSize={fontSize} textAnchor={dense ? 'start' : 'middle'} />
          </Bar>
          {hasNegative && <ReferenceLine y={0} stroke="var(--line-strong)" />}
          {figures.average !== null && (
            <ReferenceLine y={figures.average} stroke="var(--signal)" strokeWidth={1.5} strokeDasharray="4 4" />
          )}
          {budget !== undefined && <ReferenceLine y={budget} stroke="var(--signal)" strokeWidth={1.5} />}
        </BarChart>
      </ChartContainer>

      {/* The caption and the table say the same in words, so the legend is visual only. */}
      <ul aria-hidden="true" className="flex flex-wrap justify-end gap-x-6 gap-y-1">
        <li className="label-mono flex items-center gap-2 text-muted-foreground">
          <svg width="10" height="10" className="shrink-0">
            <rect x="0.5" y="0.5" width="9" height="9" fill={`url(#${hatchId})`} stroke="var(--ink)" />
          </svg>
          {columnLabel(month)}
        </li>
        {figures.average !== null && (
          <li className="label-mono flex items-center gap-2 text-muted-foreground">
            <span className="w-4 border-t border-dashed border-signal" />
            {m.spending_average()}
          </li>
        )}
        {budget !== undefined && (
          <li className="label-mono flex items-center gap-2 text-muted-foreground">
            <span className="w-4 border-t border-signal" />
            {m.budgets_monthly()}
          </li>
        )}
      </ul>

      {/* The table is the chart's data for screen readers. It hides inside a wrapper: a table's own
          clipping never reaches its caption box. */}
      <div className="sr-only">
        <table>
          <caption>{m.spending_chart_aria({ name: title, currency })}</caption>
          <thead>
            <tr>
              <th scope="col">{m.history_month()}</th>
              <th scope="col">{m.label_expense()}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.month}>
                <th scope="row">{columnLabel(point.month)}</th>
                <td>{formatMoney(point.amount, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
