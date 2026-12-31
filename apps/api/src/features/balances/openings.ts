import { sourceKey } from '../../shared/source-key.ts';
import type { SourceColumns } from '../accounts/source';
import { walk, type Ledger } from './compute-balances.ts';

type Adjustment = Ledger['adjustments'][number];

/** Before any movement a ledger can hold. */
const LEDGER_START = new Date(-8_640_000_000_000_000);

/** Which source and which balance a row belongs to: a debit card spends from its product, and a card owes per currency. */
function ledgerKeys(ledger: Ledger) {
  const productOfDebit = new Map(ledger.cards.filter((c) => c.kind === 'debit').map((c) => [c.id, c.productId]));
  const sourceOf = (row: SourceColumns): string => {
    const productId = row.productId ?? productOfDebit.get(row.cardId ?? '');
    if (productId) return sourceKey({ type: 'product', id: productId });
    if (row.cashWalletId) return sourceKey({ type: 'cash_wallet', id: row.cashWalletId });
    return sourceKey({ type: 'card', id: row.cardId! });
  };
  const balanceOf = (row: SourceColumns, currency: string) => `${sourceOf(row)}:${currency}`;
  return { sourceOf, balanceOf };
}

/** The dates a balance moved, both sides of a transfer included, for the rows `owns` accepts. */
const movementDates = (ledger: Ledger, owns: (row: SourceColumns, currency: string) => boolean): Date[] => [
  ...ledger.transactions.filter((t) => owns(t, t.currency)).map((t) => t.occurredAt),
  ...ledger.transfers.flatMap((t) => {
    const from = { productId: t.fromProductId, cashWalletId: t.fromCashWalletId, cardId: null };
    const to = { productId: t.toProductId, cashWalletId: t.toCashWalletId, cardId: t.toCardId };
    return [
      ...(owns(from, t.sentCurrency) ? [t.sentAt] : []),
      ...(t.receivedAt && owns(to, t.receivedCurrency) ? [t.receivedAt] : []),
    ];
  }),
];

/**
 * Whether an adjustment about to be written gives a balance its opening. Either nothing on that
 * balance is dated before it, or it is the balance's first adjustment and the source moved before
 * the user added it to the app: the account existed already, so it did not start from 0.
 */
export function isOpening(
  ledger: Ledger,
  adjustment: SourceColumns & { currency: string; adjustedAt: Date },
  /** The start of the day the source was added, in the user's timezone. */
  addedOn: Date,
): boolean {
  const { sourceOf, balanceOf } = ledgerKeys(ledger);
  const source = sourceOf(adjustment);
  const balance = balanceOf(adjustment, adjustment.currency);
  const onBalance = (row: SourceColumns, currency: string) => balanceOf(row, currency) === balance;
  const adjusted = ledger.adjustments.filter((a) => onBalance(a, a.currency)).map((a) => a.adjustedAt);
  const isFirstDated = [...movementDates(ledger, onBalance), ...adjusted].every((at) => at > adjustment.adjustedAt);
  const existedBefore = movementDates(ledger, (row) => sourceOf(row) === source).some((at) => at < addedOn);
  return isFirstDated || (adjusted.length === 0 && existedBefore);
}

/**
 * The opening of every balance that has one: the adjustment its past works back from. It is the earliest
 * dated one, which may not be the marked one: an older observation recorded later is the earliest balance
 * known. The one rule for it, so the history, the list and the correction can never disagree.
 */
export function openingAdjustments<A extends Adjustment>(ledger: Ledger & { adjustments: A[] }): Set<A> {
  const { balanceOf } = ledgerKeys(ledger);
  const earliest = new Map<string, A>();
  const opened = new Set<string>();
  for (const adjustment of ledger.adjustments) {
    const key = balanceOf(adjustment, adjustment.currency);
    if (adjustment.isOpening) opened.add(key);
    const known = earliest.get(key);
    if (!known || adjustment.adjustedAt < known.adjustedAt) earliest.set(key, adjustment);
  }
  return new Set([...earliest].filter(([key]) => opened.has(key)).map(([, adjustment]) => adjustment));
}

/**
 * The same ledger with the past worked back from each opening balance. Replayed as it is, a balance
 * starts from 0 and steps to the opening on its date, so movements imported later but dated before it
 * show a past the account never had. Here the balance starts from what the opening had to add: the
 * observed balance minus everything dated before it.
 *
 * The observation stays on its date and adds nothing there, so from it on every balance is the same
 * as without this (design D2).
 */
export function workBackOpenings(ledger: Ledger): Ledger {
  const anchors: Set<Adjustment> = openingAdjustments(ledger);
  if (anchors.size === 0) return ledger;

  const { effects } = walk(ledger);
  return {
    ...ledger,
    adjustments: ledger.adjustments.flatMap((adjustment) => {
      const effect = anchors.has(adjustment) ? effects.get(adjustment) : undefined;
      if (!effect) return [adjustment];
      const start: Adjustment = {
        ...adjustment,
        observedBalanceCents: null,
        deltaCents: effect.deltaCents,
        settledBasisCents: effect.basisDeltaCents,
        adjustedAt: LEDGER_START,
      };
      // Foreign debt that crosses 0 on the way drops its basis, so the opening sets it again.
      return [start, { ...adjustment, settledBasisCents: effect.settledBasisCents }];
    }),
  };
}
