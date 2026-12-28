import { normalize } from '../transactions/suggest-key.ts';
import { isSimilarAmount } from './similar-amount.ts';

/**
 * Which detected subscriptions the user already answered, by dismissing them or by having them as a
 * recurring expense (#215). Pure, so the rules test without D1.
 *
 * A merchant can charge two plans, and a plan can change its price. An answer is about one plan, so
 * it hides one suggestion, the nearest in amount, and never one proven to be another plan: charged
 * side by side with the answered one. Without that proof a different amount counts as a new price,
 * so an answer sticks.
 */

export type SubscriptionFrequency = 'monthly' | 'yearly';

/** A charge with its party: who it was paid to, as the detection groups it. */
export type PartyCharge = {
  id: string;
  party: string;
  currency: string;
  amountCents: number;
  occurredAt: string;
  /** The recurring expense it is linked to, if any. */
  recurringExpenseId: string | null;
};

export type DetectedSubscription = {
  party: string;
  currency: string;
  frequency: SubscriptionFrequency;
  amountCents: number;
  name: string;
  charges: PartyCharge[];
};

export type ActiveRecurring = {
  id: string;
  name: string;
  amountCents: number;
  currency: string;
  frequency: string;
};

type Answer = {
  currency: string;
  amountCents: number;
  /** The recurring expense that answers, whose linked charges are known to be its own. */
  recurringExpenseId: string | null;
  concerns: (item: DetectedSubscription) => boolean;
};

/** Two charges closer than this belong to two plans: a single one leaves at least 24 or 330 days. */
const SIDE_BY_SIDE_DAYS = { monthly: 24, yearly: 330 } as const;
/** One charge side by side is a change of plan halfway through a period; two are two plans. */
const MIN_SIDE_BY_SIDE = 2;
const DAY_MS = 86_400_000;

const samePlace = (a: { party: string; currency: string }, b: { party: string; currency: string }) =>
  a.party === b.party && a.currency === b.currency;

/** The suggestion's key, which a dismissal stores: it carries the amount to tell two plans apart. */
export const subscriptionKey = (item: Omit<DetectedSubscription, 'name' | 'charges'>) =>
  `${item.party}|${item.currency}|${item.frequency}|${item.amountCents}`;

/** Reads back a stored key; one that is not a suggestion's answers nothing. */
function dismissalAnswer(key: string): Answer | undefined {
  const [, party, currency, frequency, amount] = /^(.+)\|([^|]+)\|(monthly|yearly)\|(\d+)$/.exec(key) ?? [];
  if (!party || !currency) return undefined;
  return {
    currency,
    amountCents: Number(amount),
    recurringExpenseId: null,
    concerns: (item) => samePlace(item, { party, currency }) && item.frequency === frequency,
  };
}

/** A recurring expense is known by the charges linked to it, whatever its name, and by its name. */
function recurringAnswer(row: ActiveRecurring, charges: readonly PartyCharge[]): Answer {
  const linked = charges.filter((charge) => charge.recurringExpenseId === row.id);
  const name = normalize(row.name);
  return {
    currency: row.currency,
    amountCents: row.amountCents,
    recurringExpenseId: row.id,
    concerns: (item) =>
      item.frequency === row.frequency &&
      (normalize(item.name) === name || linked.some((charge) => samePlace(charge, item))),
  };
}

const isSamePrice = (answer: Answer, item: DetectedSubscription) =>
  answer.currency === item.currency && isSimilarAmount(item.amountCents, answer.amountCents);

/** Whether the item was charged side by side with the answered plan, so it is another one. */
function isAnotherPlan(answer: Answer, item: DetectedSubscription, charges: readonly PartyCharge[]): boolean {
  const own = new Set(item.charges.map((charge) => charge.id));
  const answered = charges.filter(
    (charge) =>
      !own.has(charge.id) &&
      ((answer.recurringExpenseId !== null && charge.recurringExpenseId === answer.recurringExpenseId) ||
        (samePlace(charge, item) &&
          charge.currency === answer.currency &&
          isSimilarAmount(charge.amountCents, answer.amountCents))),
  );
  const limit = SIDE_BY_SIDE_DAYS[item.frequency] * DAY_MS;
  const sideBySide = item.charges.filter((charge) =>
    answered.some((other) => Math.abs(Date.parse(charge.occurredAt) - Date.parse(other.occurredAt)) < limit),
  );
  return sideBySide.length >= MIN_SIDE_BY_SIDE;
}

/** How far the price is from the answered one; another currency cannot be compared, so it goes last. */
const priceDistance = (answer: Answer, item: DetectedSubscription) =>
  answer.currency === item.currency ? Math.abs(item.amountCents - answer.amountCents) : Number.MAX_SAFE_INTEGER;

/** The detected subscriptions still waiting for an answer. */
export function unansweredSubscriptions<T extends DetectedSubscription>(
  detected: readonly T[],
  input: {
    /** Every charge of the history, the linked ones included: they tell two plans from a new price. */
    charges: readonly PartyCharge[];
    activeRecurring: readonly ActiveRecurring[];
    /** The keys of the suggestions the user dismissed. */
    dismissed: readonly string[];
  },
): T[] {
  const answers = [
    ...input.dismissed.flatMap((key) => dismissalAnswer(key) ?? []),
    ...input.activeRecurring.map((row) => recurringAnswer(row, input.charges)),
  ];
  const pairs = answers
    .flatMap((answer) =>
      detected
        .filter(
          (item) => answer.concerns(item) && (isSamePrice(answer, item) || !isAnotherPlan(answer, item, input.charges)),
        )
        .map((item) => ({ answer, item, distance: priceDistance(answer, item) })),
    )
    .sort((a, b) => a.distance - b.distance);

  const spent = new Set<Answer>();
  const answered = new Set<T>();
  for (const { answer, item } of pairs) {
    if (spent.has(answer) || answered.has(item)) continue;
    spent.add(answer);
    answered.add(item);
  }
  return detected.filter((item) => !answered.has(item));
}
