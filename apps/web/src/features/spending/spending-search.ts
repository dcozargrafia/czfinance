import { z } from 'zod';

/** The complete months the page can compare with. */
export const PERIODS = [3, 6, 12] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = 3;

// The choices live in the URL, so a reload keeps them and a link shares them. An older link's
// `?month=` is dropped here: the page always ends today.
export const spendingSearch = z.object({
  /** Absent means the default period. */
  months: z.literal(PERIODS).optional().catch(undefined),
  /** The category in the chart, with its currency; absent means the total. */
  category: z.string().optional().catch(undefined),
  currency: z.string().optional().catch(undefined),
});

export type SpendingSearch = z.infer<typeof spendingSearch>;
