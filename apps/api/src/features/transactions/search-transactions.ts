import { z } from 'zod';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { requireSettings } from '../settings/get-settings';
import { listTransactions, listTransactionsInput, searchQuery } from './list-transactions';
import { searchLine } from './search-line';

export const searchTransactionsInput = listTransactionsInput.extend({
  q: searchQuery.min(1),
});

/**
 * MCP tool adapter over `listTransactions`: returns one-line summaries so an agent can scan
 * twenty matches instead of twenty full objects, then fetch details only for the ones that matter.
 */
export async function searchTransactions(
  db: Db,
  userId: string,
  locale: Locale,
  input: z.infer<typeof searchTransactionsInput>,
) {
  const [movements, { timezone }] = await Promise.all([
    listTransactions(db, userId, locale, { ...input, limit: input.limit ?? 20 }),
    requireSettings(db, userId),
  ]);
  return movements.map((row) => searchLine(row, timezone));
}
