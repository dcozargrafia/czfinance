import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { bankConnection } from './bank-connection.schema';
import { DEFAULT_CONSENT_DAYS, enableBanking } from './enable-banking-client';
import { countryQuery } from './list-aspsps';
import { readCredentials } from './read-credentials';
import { refuseGuest } from './refuse-guest';

const DAY_SECONDS = 86_400;

export const startConnectionInput = z.object({
  aspspName: z.string().trim().min(1).max(200),
  country: countryQuery,
});

/**
 * Starts a bank authorization: a random single-use state is stored with the user, and the provider
 * returns the URL the browser goes to. The row is written only once the provider accepted the
 * request, so a failed attempt leaves nothing behind.
 */
export async function startConnection(
  db: Db,
  userId: string,
  input: z.infer<typeof startConnectionInput>,
  { secret, origin }: { secret: string | undefined; origin: string },
): Promise<{ url: string }> {
  await refuseGuest(db, userId);
  const bank = enableBanking(await readCredentials(db, userId, secret));
  const aspsp = (await bank.aspsps(input.country)).find((item) => item.name === input.aspspName);
  if (!aspsp) throw new AppError('bank_not_found', 404);

  const state = crypto.randomUUID();
  const consentSeconds = aspsp.maximum_consent_validity ?? DEFAULT_CONSENT_DAYS * DAY_SECONDS;
  const url = await bank.startAuth({
    access: { valid_until: new Date(Date.now() + consentSeconds * 1000).toISOString() },
    aspsp: { name: aspsp.name, country: aspsp.country },
    state,
    redirect_url: `${origin}/api/bank-sync/callback`,
    psu_type: 'personal',
  });
  await db.insert(bankConnection).values({
    userId,
    aspspName: aspsp.name,
    aspspCountry: aspsp.country,
    status: 'pending',
    authState: state,
  });
  return { url };
}
