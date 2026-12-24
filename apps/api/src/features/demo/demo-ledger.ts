import * as m from '@dqfinance/i18n/messages';
import type { Locale } from '../../shared/locale';

/**
 * The demo ledger, as data.
 *
 * Fixed on purpose: every guest sees the same numbers, and the screenshots on the landing
 * page stay true. Nothing here touches the database, so the plan can be checked on its own.
 */

export const DEMO_CURRENCY = 'USD';
export const DEMO_COUNTRY = 'US';
export const DEMO_TIMEZONE = 'America/New_York';
/** How many months of history the ledger carries. */
export const DEMO_MONTHS = 6;

/** The sources a movement can come from. */
export type DemoSource = 'checking' | 'savings' | 'card' | 'cash';

/** The movements of a month, repeated over the demo's months. */
const MONTHLY = [
  {
    day: 1,
    type: 'income',
    amount: 3200,
    category: 'salary',
    source: 'checking',
    title: 'salary',
  },
  {
    day: 3,
    type: 'expense',
    amount: 1450,
    category: 'housing',
    source: 'checking',
    title: 'rent',
  },
  { day: 5, type: 'expense', amount: 6.5, category: 'food', source: 'cash', title: 'coffee' },
  { day: 8, type: 'expense', amount: 118.4, category: 'food', source: 'card', title: 'groceries' },
  { day: 9, type: 'expense', amount: 2.75, category: 'transport', source: 'cash', title: 'fare' },
  {
    day: 12,
    type: 'expense',
    amount: 59.99,
    category: 'utilities',
    source: 'checking',
    title: 'internet',
  },
  {
    day: 15,
    type: 'expense',
    amount: 24.9,
    category: 'subscriptions',
    source: 'card',
    title: 'streaming',
  },
  { day: 17, type: 'expense', amount: 74.2, category: 'shopping', source: 'card', title: 'shopping' },
  { day: 19, type: 'expense', amount: 86.9, category: 'food', source: 'card', title: 'groceries' },
  {
    day: 21,
    type: 'expense',
    amount: 45,
    category: 'transport',
    source: 'checking',
    title: 'pass',
  },
  {
    day: 24,
    type: 'expense',
    amount: 32,
    category: 'entertainment',
    source: 'card',
    title: 'cinema',
  },
  { day: 26, type: 'expense', amount: 35, category: 'health', source: 'cash', title: 'gym' },
  {
    day: 28,
    type: 'income',
    amount: 450,
    category: 'freelance',
    source: 'checking',
    title: 'freelance',
  },
] as const;

/** The default categories the movements use. */
export type CategoryKey = (typeof MONTHLY)[number]['category'];

/** The name of the movement. */
export type TitleKey = (typeof MONTHLY)[number]['title'];

/** Recurring expenses: what lands in the "to confirm" inbox and on the calendar. */
export const RECURRING = [
  { name: 'streaming', amount: 24.9, category: 'subscriptions', inDays: 3 },
  { name: 'utility', amount: 59.99, category: 'utilities', inDays: 9 },
  { name: 'gym', amount: 39, category: 'health', inDays: 16 },
] as const;

export type DemoMovement = {
  date: string;
  type: 'income' | 'expense';
  amount: number;
  category: CategoryKey;
  source: DemoSource;
  title: TitleKey;
};

export type DemoTransfer = { date: string; to: 'savings' | 'card'; amount: number };

/** The name of a recurring expense, in the language of the ledger. */
export const recurringName = (key: (typeof RECURRING)[number]['name'], locale: Locale) =>
  m[`demo_recurring_${key}`]({}, { locale });

/** The name of the movement, in the language of the ledger. */
export const movementTitle = (key: TitleKey, locale: Locale) => m[`demo_desc_${key}`]({}, { locale });

/** The date of a day of the month, `monthsBack` months before the demo's current month. */
export const dayIn = (today: string, monthsBack: number, day: number) => {
  const date = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - monthsBack, day, 12));
  return date.toISOString().slice(0, 10);
};

/** The date `days` after the demo's today. */
export const dayFrom = (today: string, days: number) => {
  const date = new Date(`${today}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/**
 * The movements of one month: the template, minus the days that have not happened yet.
 * The current month stops at today, so the ledger never carries a future movement.
 */
export function demoMovements(today: string, monthsBack: number): DemoMovement[] {
  return MONTHLY.flatMap((movement) => {
    const date = dayIn(today, monthsBack, movement.day);
    if (monthsBack === 0 && date > today) return [];
    return [{ ...movement, date }];
  });
}

/** The transfers of one month: money set aside, and the card paid off. */
export function demoTransfers(today: string, monthsBack: number): DemoTransfer[] {
  const savingDate = dayIn(today, monthsBack, 2);
  const paymentDate = dayIn(today, monthsBack, 10);
  return [
    ...(savingDate <= today ? [{ date: savingDate, to: 'savings' as const, amount: 400 }] : []),
    ...(paymentDate <= today ? [{ date: paymentDate, to: 'card' as const, amount: 260 }] : []),
  ];
}
