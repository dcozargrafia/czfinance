import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db';
import { bankAccountLink } from './bank-account-link.schema';
import { STATE_TTL_MS } from './bank-callback';
import { bankConnection, type CONNECTION_STATUSES } from './bank-connection.schema';

export type ConnectionLink = {
  id: string;
  displayName: string | null;
  ibanLast4: string | null;
  currency: string;
  productId: string | null;
  /** The last booked day this account synced; null until its first fetch finishes. */
  syncedThrough: string | null;
};

export type ConnectionSummary = {
  id: string;
  aspspName: string;
  aspspCountry: string;
  status: (typeof CONNECTION_STATUSES)[number];
  /** ISO instant, so the response carries a string and not a Date. */
  validUntil: string | null;
  links: ConnectionLink[];
};

/**
 * What the reader is shown, which is not always what is stored: a pending row whose single-use state
 * expired never finished, and an active row past its `valid_until` is a consent that ran out.
 */
function shownStatus(
  connection: { status: (typeof CONNECTION_STATUSES)[number]; createdAt: Date; validUntil: Date | null },
  now: number,
) {
  if (connection.status === 'pending')
    return now - connection.createdAt.getTime() > STATE_TTL_MS ? 'failed' : 'pending';
  if (connection.status === 'active' && connection.validUntil !== null && connection.validUntil.getTime() <= now)
    return 'expired';
  return connection.status;
}

/** Every connection of the user with its accounts. The session id stays on the server. */
export async function listConnections(db: Db, userId: string): Promise<ConnectionSummary[]> {
  const connections = await db
    .select({
      id: bankConnection.id,
      aspspName: bankConnection.aspspName,
      aspspCountry: bankConnection.aspspCountry,
      status: bankConnection.status,
      validUntil: bankConnection.validUntil,
      createdAt: bankConnection.createdAt,
    })
    .from(bankConnection)
    .where(eq(bankConnection.userId, userId))
    .orderBy(desc(bankConnection.createdAt));
  if (connections.length === 0) return [];

  const now = Date.now();

  const links = await db
    .select({
      id: bankAccountLink.id,
      connectionId: bankAccountLink.connectionId,
      displayName: bankAccountLink.displayName,
      ibanLast4: bankAccountLink.ibanLast4,
      currency: bankAccountLink.currency,
      productId: bankAccountLink.productId,
      syncedThrough: bankAccountLink.syncedThrough,
    })
    .from(bankAccountLink)
    .where(
      and(
        eq(bankAccountLink.userId, userId),
        inArray(
          bankAccountLink.connectionId,
          connections.map((connection) => connection.id),
        ),
      ),
    )
    .orderBy(bankAccountLink.identificationHash);

  return connections.map((connection) => ({
    id: connection.id,
    aspspName: connection.aspspName,
    aspspCountry: connection.aspspCountry,
    status: shownStatus(connection, now),
    validUntil: connection.validUntil?.toISOString() ?? null,
    links: links
      .filter((link) => link.connectionId === connection.id)
      .map((link) => ({
        id: link.id,
        displayName: link.displayName,
        ibanLast4: link.ibanLast4,
        currency: link.currency,
        productId: link.productId,
        syncedThrough: link.syncedThrough,
      })),
  }));
}
