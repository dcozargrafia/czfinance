import { getLocale } from '@dqfinance/i18n/runtime';

export type CodeItem = { code: string; label: string };

function named(type: 'region' | 'currency', codes: string[]): CodeItem[] {
  const names = new Intl.DisplayNames(getLocale(), { type });
  return codes.map((code) => ({ code, label: names.of(code) ?? code }));
}

export const countries = () => named('region', ['AR', 'BR', 'CL', 'CO', 'DE', 'ES', 'FR', 'IT', 'MX', 'PT', 'US']);
export const currencies = () => named('currency', ['EUR', 'USD', 'COP', 'MXN', 'GBP']);

export const money = (amount: number) =>
  new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }).format(amount);

export const shortMonth = (month: number) =>
  new Intl.DateTimeFormat(getLocale(), { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, month - 1, 1));
