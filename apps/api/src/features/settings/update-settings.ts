import { and, eq, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isTimeZone } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { currencyCode, toCents } from '../../shared/money';
import { requireSettings } from './get-settings';
import { LOCALES, userCurrency, userSettings } from './settings.schema';

export const updateSettingsInput = z.object({
  locale: z.enum(LOCALES).optional(),
  // An IANA zone; the days the summaries count (budgets, calendar, filters) follow it.
  timezone: z.string().refine(isTimeZone, 'Unknown IANA timezone').optional(),
  // The full list of the user's currencies; must keep the primary one.
  currencies: z.array(currencyCode).min(1).max(20).optional(),
  // The cap on what the user spends in a month; null clears it.
  spendingTarget: z.number().nonnegative().multipleOf(0.01).nullish(),
  // How many days before a bill falls due the app warns; null stops the warning.
  reminderLeadDays: z.number().int().min(0).max(60).nullish(),
});

export async function updateSettings(db: Db, userId: string, input: z.infer<typeof updateSettingsInput>) {
  const settings = await requireSettings(db, userId);
  const codes = input.currencies && [...new Set(input.currencies)];
  if (codes && !codes.includes(settings.primaryCurrency)) throw new AppError('primary_currency_required');

  const { locale, timezone, spendingTarget, reminderLeadDays } = input;
  const scalars = {
    locale,
    timezone,
    spendingTargetCents: spendingTarget == null ? spendingTarget : toCents(spendingTarget),
    reminderLeadDays,
  };
  const update = Object.values(scalars).some((value) => value !== undefined)
    ? db.update(userSettings).set(scalars).where(eq(userSettings.userId, userId))
    : undefined;
  if (codes) {
    const currencyWrites = [
      db.delete(userCurrency).where(and(eq(userCurrency.userId, userId), notInArray(userCurrency.code, codes))),
      db
        .insert(userCurrency)
        .values(codes.map((code) => ({ userId, code })))
        .onConflictDoNothing(),
    ] as const;
    await db.batch(update ? [update, ...currencyWrites] : currencyWrites);
  } else if (update) {
    await update;
  }
  return requireSettings(db, userId);
}
