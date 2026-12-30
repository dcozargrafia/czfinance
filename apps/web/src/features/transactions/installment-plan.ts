import { installmentShares } from '@dqfinance/api/installments';

const formats = new Map<string, Intl.DateTimeFormat>();

/** "diciembre de 2026", for a YYYY-MM month in any device timezone. */
export function monthAndYear(month: string, locale: string) {
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    formats.set(locale, format);
  }
  return format.format(new Date(`${month}-01T12:00Z`));
}

/** How a spread purchase falls on its months, by the rule the spending counts with: the first one takes the cents left over. */
export function installmentPlan(amount: number, months: number, firstDay: string) {
  const [first, later] = installmentShares(Math.round(amount * 100), months) as [number, number];
  const firstMonth = firstDay.slice(0, 7);
  const [year, month] = firstMonth.split('-').map(Number) as [number, number];
  return {
    firstMonth,
    lastMonth: new Date(Date.UTC(year, month - 1 + months - 1, 1)).toISOString().slice(0, 7),
    first: first / 100,
    later: later / 100,
  };
}
