import { m } from '#/shared/i18n'
import type { NewRecurringTransfer } from './recurring-transfers-api'

/** The cadences a recurring transfer repeats on: the same three a recurring expense offers. */
export const frequencies = [
  { value: 'weekly', label: m.frequency_weekly },
  { value: 'monthly', label: m.frequency_monthly },
  { value: 'yearly', label: m.frequency_yearly },
] as const satisfies readonly { value: NewRecurringTransfer['frequency']; label: () => string }[]

/** The amount field of this feature's forms: decimal, positive, required. */
export const amountInput = {
  type: 'number',
  step: '0.01',
  min: '0.01',
  inputMode: 'decimal',
  required: true,
  className: 'tabular-nums',
} as const
