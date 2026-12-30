import { z } from 'zod';

const isCurrency = (code: string) => Intl.supportedValuesOf('currency').includes(code);

const searchParams = z.object({
  type: z.enum(['all', 'expense', 'income']).optional().catch('all'),
  source: z.string().optional().catch(''),
  from: z.string().optional().catch(''),
  to: z.string().optional().catch(''),
  // The words to look for in the title, the description and the category.
  q: z.string().optional().catch(''),
  categoryId: z.string().optional().catch(''),
  // An amount of the spending page opens the movements that make it up: its month and its currency.
  spentMonth: z
    .string()
    .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
  spentCurrency: z.string().refine(isCurrency).optional().catch(undefined),
});

export type TransactionsSearch = z.infer<typeof searchParams>;

/** Taking the spent month away, on its own or because another filter takes its place. */
export const NO_SPENT_MONTH = { spentMonth: undefined, spentCurrency: undefined };

/**
 * The filters of the movements list, read from the URL. A spent month is a period of its own and counts
 * only expenses, so it takes the place of the dates and the type; half of it, or a wrong one, is no
 * filter. The API refuses those mixes, so a link written by hand is settled here.
 */
export function parseTransactionsSearch(search: Record<string, unknown>): TransactionsSearch {
  const parsed = searchParams.parse(search);
  return parsed.spentMonth && parsed.spentCurrency
    ? { ...parsed, type: 'expense', from: undefined, to: undefined }
    : { ...parsed, ...NO_SPENT_MONTH };
}
