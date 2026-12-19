/** Extracts `YYYY-MM` from an ISO calendar date (`YYYY-MM-DD`). */
export const monthOf = (day: string) => day.slice(0, 7);

/** Shifts a `YYYY-MM` month by `delta` calendar months. */
export function addMonths(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const total = year * 12 + (m - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

/** First and last calendar day (`YYYY-MM-DD`) of a `YYYY-MM` month. */
export function monthBounds(month: string): { start: string; end: string } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}
