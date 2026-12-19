import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { found } from '../../shared/errors';
import { bankConnection } from './bank-connection.schema';
import { enableBanking } from './enable-banking-client';
import { readCredentials } from './read-credentials';

/**
 * The PSU headers the link's bank declares in `GET /aspsps`, read on each attended fetch: the bank
 * decides them, so a stored copy could be stale. A bank that is not in the list declares none.
 *
 * `null` means the list could not be read, which is not the same as "declares none": the caller
 * must then go ahead instead of refusing, because an unreachable metadata call says nothing about
 * the fetch that follows and must never cost the user the mapping or the sync.
 */
export async function requiredPsuHeaders(
  db: Db,
  userId: string,
  connectionId: string,
  secret: string | undefined,
): Promise<string[] | null> {
  const connection = found(
    await db
      .select({ name: bankConnection.aspspName, country: bankConnection.aspspCountry })
      .from(bankConnection)
      .where(and(eq(bankConnection.id, connectionId), eq(bankConnection.userId, userId)))
      .get(),
    'bank_connection_not_found',
  );
  try {
    const aspsps = await enableBanking(await readCredentials(db, userId, secret)).aspsps(connection.country);
    return aspsps.find((aspsp) => aspsp.name === connection.name)?.requiredPsuHeaders ?? [];
  } catch {
    // The provider already logged the failed call; the fetch that follows is the user's answer.
    return null;
  }
}
