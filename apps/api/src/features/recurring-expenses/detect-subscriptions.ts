import { normalize } from '../transactions/suggest-key.ts';
import type { SourceRef } from '../accounts/source.ts';
import {
  subscriptionKey,
  unansweredSubscriptions,
  type ActiveRecurring,
  type DetectedSubscription,
  type SubscriptionFrequency,
} from './answered-subscriptions.ts';
import { isSimilarAmount } from './similar-amount.ts';

/**
 * Subscriptions the ledger already has but no recurring row owns: a normalized counterparty,
 * a similar amount and a regular monthly or yearly rhythm. Pure, so the rules test without D1.
 */

export type SubscriptionCharge = {
  id: string;
  description: string | null;
  title: string | null;
  amountCents: number;
  currency: string;
  occurredAt: string;
  categoryId: string;
  source: SourceRef;
  /** The recurring expense it is linked to: never suggested again, but it tells two plans apart. */
  recurringExpenseId: string | null;
};

type KeyedCharge = SubscriptionCharge & { party: string };

export type SubscriptionSuggestion = {
  /** Counterparty key, currency, cadence and amount: two plans of one merchant have two keys. */
  key: string;
  name: string;
  frequency: SubscriptionFrequency;
  amountCents: number;
  currency: string;
  source: SourceRef;
  categoryId: string;
  lastChargeOn: string;
  chargeCount: number;
  movementIds: string[];
};

export type DetectionInput = {
  charges: readonly SubscriptionCharge[];
  /** Active recurring expenses of the user: a subscription already tracked is not suggested. */
  activeRecurring: readonly ActiveRecurring[];
  /** Suggestion keys the user dismissed. */
  dismissed: readonly string[];
  now: string;
};

const DAY_MS = 86_400_000;
/** Three hits, two gaps: two charges alone are a coincidence. */
const MIN_CHARGES = 3;
/** Gap bands in days: monthly 30 ± 6, yearly 365 ± 35 (leap years and month lengths). */
const BANDS = {
  monthly: { min: 24, max: 36, stale: 45 },
  yearly: { min: 330, max: 400, stale: 410 },
} as const;
const NAME_MAX = 80;
const KEY_TEXT_MAX = 200;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2) : sorted[middle]!;
};

const dayGap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const text = (charge: SubscriptionCharge) => charge.description?.trim() || charge.title?.trim() || '';

/** Normalized counterparty key of a bank text, matching how suggest-key.ts keys movements. */
function chargeKey(charge: SubscriptionCharge): string | undefined {
  // Capped so a suggestion key always fits the dismiss endpoint's 300-character limit.
  const name = charge.description ? normalize(charge.description).slice(0, KEY_TEXT_MAX) : '';
  if (name) return `expense|name|${name}`;
  const concept = charge.title ? normalize(charge.title.replace(/\d/g, ' ')).slice(0, KEY_TEXT_MAX) : '';
  if (/\p{L}/u.test(concept)) return `expense|concept|${concept}`;
  return undefined;
}

/** Splits a group into amount tiers: a charge joins the cluster whose median it is near. */
function clusters(charges: KeyedCharge[]): KeyedCharge[][] {
  const result: KeyedCharge[][] = [];
  for (const charge of charges) {
    let best: KeyedCharge[] | undefined;
    let bestDistance = Infinity;
    for (const cluster of result) {
      const anchor = median(cluster.map((member) => member.amountCents));
      const distance = Math.abs(charge.amountCents - anchor);
      if (isSimilarAmount(charge.amountCents, anchor) && distance < bestDistance) {
        best = cluster;
        bestDistance = distance;
      }
    }
    if (best) best.push(charge);
    else result.push([charge]);
  }
  return result;
}

/** The newest run of charges whose consecutive gaps all fit the cadence band. */
function streak(charges: KeyedCharge[], band: { min: number; max: number }): KeyedCharge[] {
  let start = charges.length - 1;
  while (start > 0) {
    const gap = dayGap(charges[start - 1]!.occurredAt, charges[start]!.occurredAt);
    if (gap < band.min || gap > band.max) break;
    start -= 1;
  }
  return charges.slice(start);
}

/** Cadence of the newest streak, or none when it is not a monthly or yearly pattern. */
function cadence(
  charges: KeyedCharge[],
  now: string,
): { frequency: SubscriptionFrequency; run: KeyedCharge[] } | undefined {
  for (const frequency of ['monthly', 'yearly'] as const) {
    const band = BANDS[frequency];
    const run = streak(charges, band);
    if (run.length < MIN_CHARGES) continue;
    if (dayGap(run[run.length - 1]!.occurredAt, now) > band.stale) continue;
    return { frequency, run };
  }
  return undefined;
}

/** The most used category among the charges, the most recent on a tie. */
function mostUsedCategory(charges: KeyedCharge[]): string {
  const counts = new Map<string, number>();
  for (const charge of charges) counts.set(charge.categoryId, (counts.get(charge.categoryId) ?? 0) + 1);
  let best = charges[charges.length - 1]!.categoryId;
  let bestCount = 0;
  for (let index = charges.length - 1; index >= 0; index -= 1) {
    const id = charges[index]!.categoryId;
    const count = counts.get(id) ?? 0;
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}

type Detected = DetectedSubscription & { charges: KeyedCharge[] };

/** Every subscription a group of charges of one party and currency holds, answered or not. */
function detectInGroup(group: KeyedCharge[], now: string): Detected[] {
  const ordered = [...group].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return clusters(ordered).flatMap((cluster) => {
    const pattern = cadence(cluster, now);
    if (!pattern) return [];
    const { frequency, run } = pattern;
    const last = run[run.length - 1]!;
    return {
      party: last.party,
      currency: last.currency,
      frequency,
      amountCents: median(run.map((charge) => charge.amountCents)),
      name: text(last).slice(0, NAME_MAX),
      charges: run,
    };
  });
}

function toSuggestion(item: Detected): SubscriptionSuggestion {
  const last = item.charges[item.charges.length - 1]!;
  return {
    key: subscriptionKey(item),
    name: item.name,
    frequency: item.frequency,
    amountCents: item.amountCents,
    currency: item.currency,
    source: last.source,
    categoryId: mostUsedCategory(item.charges),
    lastChargeOn: last.occurredAt,
    chargeCount: item.charges.length,
    movementIds: item.charges.map((charge) => charge.id),
  };
}

export function detectSubscriptions(input: DetectionInput): SubscriptionSuggestion[] {
  const charges = input.charges.flatMap((charge) => {
    const party = chargeKey(charge);
    return party ? [{ ...charge, party }] : [];
  });
  const groups = new Map<string, KeyedCharge[]>();
  for (const charge of charges) {
    if (charge.recurringExpenseId) continue;
    const groupKey = `${charge.party}|${charge.currency}`;
    const group = groups.get(groupKey) ?? [];
    group.push(charge);
    groups.set(groupKey, group);
  }
  const detected = [...groups.values()].flatMap((group) => detectInGroup(group, input.now));

  return unansweredSubscriptions(detected, { ...input, charges })
    .map(toSuggestion)
    .sort((a, b) => b.lastChargeOn.localeCompare(a.lastChargeOn) || a.name.localeCompare(b.name));
}
