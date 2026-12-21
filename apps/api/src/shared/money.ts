import { z } from 'zod';

// Amounts are stored as integer hundredths of the currency unit for every currency.
// Not ISO minor units on purpose: ICU reports 0 digits for COP, which would silently round away cents.
export const toCents = (amount: number) => Math.round(amount * 100);

export const fromCents = (cents: number) => cents / 100;

/** A positive decimal amount with at most 2 decimals, e.g. 45000.5. The cap keeps the cents inside
 * a 64-bit integer, so a wild amount fails as invalid input and not as a database error. */
export const moneyAmount = z.number().positive().max(1e12).multipleOf(0.01);

/** ISO 4217 code, normalized to upper case. */
export const currencyCode = z
  .string()
  .length(3)
  .toUpperCase()
  .refine((code) => Intl.supportedValuesOf('currency').includes(code), 'Unknown ISO 4217 currency');

const moneyFormats = new Map<string, Intl.NumberFormat>();

/**
 * "1234,56 €" in the user's language, for text the API writes itself (a push). Always 2 decimals
 * unless the amount is whole, as the web formats it: the currency default would hide COP cents.
 */
export function formatMoney(cents: number, currency: string, locale: string) {
  const key = `${locale}:${currency}`;
  let format = moneyFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      trailingZeroDisplay: 'stripIfInteger',
    });
    moneyFormats.set(key, format);
  }
  return format.format(fromCents(cents));
}
