import { m } from './i18n';

// The cadences a recurring expense or transfer repeats on; the API's `FREQUENCIES` lists the same three.
type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';

/**
 * The cadence options both recurring screens offer, each with the label it shows. They live outside
 * the two features because both need them and `recurring-transfers` may not import the earlier one.
 */
export const frequencies = [
  { value: 'weekly', label: m.frequency_weekly },
  { value: 'monthly', label: m.frequency_monthly },
  { value: 'yearly', label: m.frequency_yearly },
] as const satisfies readonly { value: RecurringFrequency; label: () => string }[];

/** The amount field of a recurring form: decimal, positive, required. */
export const amountInput = {
  type: 'number',
  step: '0.01',
  min: '0.01',
  inputMode: 'decimal',
  required: true,
  className: 'tabular-nums',
} as const;
