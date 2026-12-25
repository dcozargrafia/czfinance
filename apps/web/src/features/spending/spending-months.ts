// Pure rules for the months of the spending page. No imports, so `node --test` runs it as-is.

// Intl formatters are expensive to build, and the page renders a label per column.
const formats = new Map<string, Intl.DateTimeFormat>();

function formatMonth(month: string, locale: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale}/${options.month}/${options.year ?? ''}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    formats.set(key, format);
  }
  return format.format(new Date(`${month}-01T12:00Z`));
}

/** "nov": an axis tick, where the position already says the year. */
export const shortMonth = (month: string, locale: string) => formatMonth(month, locale, { month: 'short' });

/** "noviembre", capitalized when it opens a sentence. */
export const longMonth = (month: string, locale: string) => {
  const name = formatMonth(month, locale, { month: 'long' });
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
};

/** "nov", with the year when it is not the current month's: twelve months back repeat a name. */
export const columnMonth = (month: string, currentMonth: string, locale: string) =>
  month.slice(0, 4) === currentMonth.slice(0, 4)
    ? shortMonth(month, locale)
    : formatMonth(month, locale, { month: 'short', year: 'numeric' });

/** The first and the last day of a month, as the movements list takes them (both included). */
export function monthRange(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${lastDay}` };
}
