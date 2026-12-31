import { z } from 'zod';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { SOURCE_TYPES, sourceKey, sourceRefOf } from '../accounts/source';
import { walk } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { openingAdjustments } from '../balances/openings';

export const listBalanceAdjustmentsInput = z.object({
  sourceType: z.enum(SOURCE_TYPES),
  sourceId: z.string().min(1),
});

/**
 * Every correction, newest first. The difference is the one it makes in the replayed ledger, not the
 * stored one, which is out of date as soon as a movement or an opening dated before it changes (D1).
 */
async function readAdjustments(db: Db, userId: string) {
  const ledger = await getLedger(db, userId);
  const openings = openingAdjustments(ledger);
  const { effects } = walk(ledger);
  return ledger.adjustments
    .toSorted((a, b) => b.adjustedAt.getTime() - a.adjustedAt.getTime())
    .map((row) => ({
      id: row.id,
      source: sourceRefOf(row),
      currency: row.currency,
      observedBalance: fromCents(row.observedBalanceCents),
      delta: fromCents(effects.get(row)?.deltaCents ?? row.deltaCents),
      /** The one its balance works back from, and the only one that can be corrected (design D2). */
      isOpening: openings.has(row),
      note: row.note,
      adjustedAt: row.adjustedAt.toISOString(),
    }));
}

/** All the corrections of one source: a screen that shows them must reach the opening, the oldest one. */
export async function listSourceAdjustments(
  db: Db,
  userId: string,
  { sourceType, sourceId }: z.infer<typeof listBalanceAdjustmentsInput>,
) {
  const key = sourceKey({ type: sourceType, id: sourceId });
  return (await readAdjustments(db, userId)).filter((adjustment) => sourceKey(adjustment.source) === key);
}

/** The last 100 of every source, for an agent. */
export const listLatestAdjustments = async (db: Db, userId: string) =>
  (await readAdjustments(db, userId)).slice(0, 100);
