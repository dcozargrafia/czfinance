import { m } from '@dqfinance/i18n/messages';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  useChartMotion,
  type ChartConfig,
} from '@dqfinance/ui/chart';
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import preview from '../.storybook/preview';
import { money, shortMonth } from './shared/sample-data';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: ChartContainer });

const balances = () =>
  [
    { month: 1, assets: 8200, liabilities: 1900 },
    { month: 2, assets: 8650, liabilities: 1700 },
    { month: 3, assets: 8400, liabilities: 2300 },
    { month: 4, assets: 9900, liabilities: 1500 },
    { month: 5, assets: 10500, liabilities: 1200 },
  ].map((point) => ({ ...point, month: shortMonth(point.month) }));

const tick = { fontSize: 11, fontFamily: 'var(--font-mono)', fill: 'var(--muted-ink)' };
const amount = (value: unknown) => money(Number(value));

function BalanceLines({ withTooltip }: { withTooltip?: boolean }) {
  const motion = useChartMotion();
  const config = {
    assets: { label: m.overview_assets() },
    liabilities: { label: m.overview_liabilities() },
  } satisfies ChartConfig;
  return (
    <ChartContainer
      config={config}
      className="h-56 w-full"
      role="img"
      aria-label={m.history_aria_totals({ currency: 'EUR' })}
    >
      <LineChart data={balances()} accessibilityLayer={false} margin={{ right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <YAxis width={56} tickCount={4} tickLine={false} axisLine={false} tick={tick} />
        <XAxis dataKey="month" tickLine={false} axisLine={false} tick={tick} />
        <ChartTooltip
          defaultIndex={withTooltip ? 2 : undefined}
          cursor={{ stroke: 'var(--line-strong)' }}
          content={<ChartTooltipContent formatter={amount} />}
        />
        <Line dataKey="assets" type="monotone" stroke="var(--ink)" strokeWidth={1.5} dot={false} {...motion} />
        <Line
          dataKey="liabilities"
          type="monotone"
          stroke="var(--muted-ink)"
          strokeDasharray="4 4"
          strokeWidth={1.5}
          dot={false}
          {...motion}
        />
      </LineChart>
    </ChartContainer>
  );
}

function SpendingBars() {
  const motion = useChartMotion();
  return (
    <ChartContainer
      config={{ liabilities: { label: m.label_expense() } }}
      className="h-56 w-full"
      role="img"
      aria-label={m.spending_chart_aria({ name: m.spending_everything(), currency: 'EUR' })}
    >
      <BarChart data={balances()} accessibilityLayer={false} margin={{ top: 8 }}>
        <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: 'var(--line-strong)' }} tick={tick} />
        <ChartTooltip
          cursor={{ fill: 'var(--surface)' }}
          content={<ChartTooltipContent hideIndicator formatter={amount} />}
        />
        <Bar dataKey="liabilities" maxBarSize={32} fill="var(--ink)" {...motion} />
      </BarChart>
    </ChartContainer>
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="lines" wide>
        <BalanceLines />
      </Specimen>
      <Specimen name="lines, with the tooltip" wide>
        <BalanceLines withTooltip />
      </Specimen>
      <Specimen name="bars" wide>
        <SpendingBars />
      </Specimen>
    </Specimens>
  ),
});
