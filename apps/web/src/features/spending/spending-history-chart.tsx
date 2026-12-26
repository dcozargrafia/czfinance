import { lazy, Suspense } from 'react';
import { Skeleton } from '@dqfinance/ui/skeleton';
import type { SpendingHistoryChartProps } from './spending-history-chart-graph';

// Recharts is ~344 kB. This boundary keeps it out of the chunk that paints the table.
const SpendingHistoryChartGraph = lazy(() => import('./spending-history-chart-graph'));

/** What one category, or everything, cost each month, against its average. */
export function SpendingHistoryChart(props: SpendingHistoryChartProps) {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full" aria-busy="true" />}>
      <SpendingHistoryChartGraph {...props} />
    </Suspense>
  );
}
