import { z } from 'zod';
import type { Db } from '../../db';
import { DEFAULT_CONSENT_DAYS, enableBanking } from './enable-banking-client';
import { readCredentials } from './read-credentials';

const DAY_SECONDS = 86_400;

export const countryQuery = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/)
  .default('ES');

export const aspspsQuery = z.object({ country: countryQuery });

/** A bank the user may connect, with the consent the bank allows, in whole days. */
export type BankListItem = { name: string; country: string; logo: string | null; maxConsentDays: number };

/** The banks the user's own application can reach in a country, for the picker. */
export async function listAspsps(
  db: Db,
  userId: string,
  country: string,
  secret: string | undefined,
): Promise<BankListItem[]> {
  const aspsps = await enableBanking(await readCredentials(db, userId, secret)).aspsps(country);
  return aspsps.map((aspsp) => ({
    name: aspsp.name,
    country: aspsp.country,
    logo: aspsp.logo ?? null,
    maxConsentDays: Math.round((aspsp.maximum_consent_validity ?? DEFAULT_CONSENT_DAYS * DAY_SECONDS) / DAY_SECONDS),
  }));
}
