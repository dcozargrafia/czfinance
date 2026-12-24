// Pure rules for the partial under a period total. No imports, so `node --test` runs it as-is.

type Summary = { currency: string }[];

export type Partial = { direction: 'up' | 'down'; sign: '+' | '−'; amount: number };

/** Whether a period reached this currency at all. A currency only the previous period reached gets no line. */
export function reached(rows: Summary, currency: string) {
  return rows.some((row) => row.currency === currency);
}

/** Whether a query holds its own data: not loading, not failed, and not the previous key's placeholder. */
export const isSettled = (query: { data?: unknown; error: unknown; isPlaceholderData: boolean }) =>
  query.data !== undefined && !query.isPlaceholderData && !query.error;

/**
 * The change of one total against the previous period: which way it went, the sign that goes before
 * the amount, and how much it moved, always positive. Undefined when nothing moved, so a period that
 * repeated itself draws no line. Takes and returns major units (what the summary holds); the
 * subtraction runs in integer cents, so decimals never drift.
 */
export function partial(current: number, previous: number): Partial | undefined {
  const cents = Math.round(current * 100) - Math.round(previous * 100);
  if (cents === 0) return undefined;
  const up = cents > 0;
  return { direction: up ? 'up' : 'down', sign: up ? '+' : '−', amount: Math.abs(cents) / 100 };
}
