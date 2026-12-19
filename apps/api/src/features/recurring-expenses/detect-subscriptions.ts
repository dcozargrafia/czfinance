import { normalize } from '../transactions/suggest-key.ts';
import type { SourceRef } from '../accounts/source.ts';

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
  counterpartyId: string | null;
  source: SourceRef;
};

export type SubscriptionSuggestion = {
  /** Stable identity of the suggestion: counterparty key, currency and cadence. */
  key: string;
  name: string;
  frequency: 'monthly' | 'yearly';
  amountCents: number;
  currency: string;
  source: SourceRef;
  categoryId: string;
  counterpartyId: string | null;
  lastChargeOn: string;
  chargeCount: number;
  movementIds: string[];
};

export type DetectionInput = {
  charges: readonly SubscriptionCharge[];
  /** Active recurring expenses of the user: a subscription already tracked is not suggested. */
  activeRecurring: readonly { name: string; counterpartyId: string | null }[];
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
/** Amount tolerance: 15% of the cluster's median, with a 50-cent floor for cheap charges. */
const TOLERANCE_RATE = 0.15;
const TOLERANCE_FLOOR_CENTS = 50;
const NAME_MAX = 80;
const KEY_TEXT_MAX = 200;

type Group = { key: string; currency: string; charges: SubscriptionCharge[] };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2) : sorted[middle]!;
};

const toleranceFor = (anchor: number) => Math.max(TOLERANCE_FLOOR_CENTS, Math.round(anchor * TOLERANCE_RATE));

const dayGap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const text = (charge: SubscriptionCharge) => charge.description?.trim() || charge.title?.trim() || '';

/** Normalized counterparty key of a bank text, matching how suggest-key.ts keys movements. */
function chargeKey(charge: SubscriptionCharge): string | undefined {
  // Capped so a suggestion key always fits the dismiss endpoint's 300-character limit.
  const name = charge.description ? normalize(charge.description).slice(0, KEY_TEXT_MAX) : '';
  if (name) return `expense|name|${name}`;
  const concept = charge.title ? normalize(charge.title.replace(/\d/g, ' ')) : '';
  if (/\p{L}/u.test(concept)) return `expense|concept|${concept}`;
  return undefined;
}

/** Splits a group into amount tiers: a charge joins the cluster whose median it is near. */
function clusters(charges: SubscriptionCharge[]): SubscriptionCharge[][] {
  const result: SubscriptionCharge[][] = [];
  for (const charge of charges) {
    let best: SubscriptionCharge[] | undefined;
    let bestDistance = Infinity;
    for (const cluster of result) {
      const anchor = median(cluster.map((member) => member.amountCents));
      const distance = Math.abs(charge.amountCents - anchor);
      if (distance <= toleranceFor(anchor) && distance < bestDistance) {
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
function streak(charges: SubscriptionCharge[], band: { min: number; max: number }): SubscriptionCharge[] {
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
  charges: SubscriptionCharge[],
  now: string,
): { frequency: 'monthly' | 'yearly'; run: SubscriptionCharge[] } | undefined {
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
function mostUsedCategory(charges: SubscriptionCharge[]): string {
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

const sharedCounterparty = (charges: SubscriptionCharge[]): string | null => {
  const ids = new Set(charges.map((charge) => charge.counterpartyId));
  return ids.size === 1 ? (charges[0]!.counterpartyId ?? null) : null;
};

export function detectSubscriptions(input: DetectionInput): SubscriptionSuggestion[] {
  const groups = new Map<string, Group>();
  for (const charge of input.charges) {
    const key = chargeKey(charge);
    if (!key) continue;
    const groupKey = `${key}|${charge.currency}`;
    const group = groups.get(groupKey) ?? { key, currency: charge.currency, charges: [] };
    group.charges.push(charge);
    groups.set(groupKey, group);
  }

  const dismissed = new Set(input.dismissed);
  const tracked = new Set(input.activeRecurring.map((row) => normalize(row.name)));
  const suggestions: SubscriptionSuggestion[] = [];

  for (const group of groups.values()) {
    const ordered = [...group.charges].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    for (const cluster of clusters(ordered)) {
      if (cluster.length < MIN_CHARGES) continue;
      const pattern = cadence(cluster, input.now);
      if (!pattern) continue;
      const { frequency, run } = pattern;
      const last = run[run.length - 1]!;
      const name = text(last).slice(0, NAME_MAX);
      const key = `${group.key}|${group.currency}|${frequency}`;
      if (dismissed.has(key)) continue;
      if (tracked.has(normalize(name))) continue;
      suggestions.push({
        key,
        name,
        frequency,
        amountCents: median(run.map((charge) => charge.amountCents)),
        currency: group.currency,
        source: last.source,
        categoryId: mostUsedCategory(run),
        counterpartyId: sharedCounterparty(run),
        lastChargeOn: last.occurredAt,
        chargeCount: run.length,
        movementIds: run.map((charge) => charge.id),
      });
    }
  }

  return suggestions.sort((a, b) => b.lastChargeOn.localeCompare(a.lastChargeOn) || a.name.localeCompare(b.name));
}
