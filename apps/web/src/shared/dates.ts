import { currentLocale, type Locale } from './i18n.ts';
import { dayIn, noonIn } from './zoned-day.ts';
import { userTimeZone as zone } from './time-zone.ts';

export { setUserTimeZone } from './time-zone.ts';

const dateFormats = new Map<string, Intl.DateTimeFormat>();
const dateOptions = { day: 'numeric', month: 'short', year: 'numeric' } as const;

function dateFormat(locale: Locale) {
  // A formatter would pin the device timezone at construction; keep the unset fallback live.
  const timeZone = zone();
  if (timeZone === undefined) return new Intl.DateTimeFormat(locale, dateOptions);

  const key = `${locale}:${timeZone}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { ...dateOptions, timeZone });
    dateFormats.set(key, format);
  }
  return format;
}

/** The calendar day an instant falls on, in the user's timezone. */
const dayOf = (at: Date) => {
  const timeZone = zone();
  return timeZone ? dayIn(timeZone, at) : at.toLocaleDateString('sv');
};

/** Today's calendar date as YYYY-MM-DD, for date inputs. */
export const today = () => dayOf(new Date());

/** Today at device-local noon: its local getters read the user's calendar day, for the period helpers. */
export const todayDate = () => new Date(`${today()}T12:00`);

/** Noon keeps the chosen calendar day in any UTC offset. */
export const dayToIso = (day: string) => {
  const timeZone = zone();
  return timeZone ? noonIn(timeZone, day) : new Date(`${day}T12:00`).toISOString();
};

/** What a form sends for a movement or a transfer: one dated today counts at once, even before noon. */
export const movementDayToIso = (day: string) => {
  const now = new Date();
  return day === dayOf(now) ? now.toISOString() : dayToIso(day);
};

export const formatDate = (iso: string, locale: Locale = currentLocale()) => dateFormat(locale).format(new Date(iso));

export const formatDay = (day: string, locale: Locale = currentLocale()) =>
  dateFormat(locale).format(new Date(dayToIso(day)));

const shortDays = new Map<Locale, Intl.DateTimeFormat>();

/** "30 dic": a day where the year is not in doubt, like the ticks of an axis. */
export const formatShortDay = (day: string, locale: Locale = currentLocale()) => {
  const format =
    shortDays.get(locale) ?? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  shortDays.set(locale, format);
  return format.format(new Date(`${day}T12:00Z`));
};

/** The date part of an ISO datetime, in the user's timezone. */
export const isoToDay = (iso: string) => dayOf(new Date(iso));
