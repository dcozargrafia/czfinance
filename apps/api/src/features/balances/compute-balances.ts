import { sourceKey } from '../../shared/source-key.ts';
import type { SourceRef } from '../accounts/source';

function adjustmentBasis(delta: number, units: number, basis: number): number {
  const divisor = BigInt(Math.abs(units));
  const numerator = BigInt(delta) * BigInt(basis) * BigInt(Math.sign(units));
  // Round the magnitude half up, then restore the sign for debt reductions and credits.
  return Number(numerator < 0n ? -((-numerator + divisor / 2n) / divisor) : (numerator + divisor / 2n) / divisor);
}

/**
 * Pure core of the Balances module: applies the balance rules of design D1 to every movement row.
 * All amounts are integer cents.
 */
export type Ledger = {
  products: {
    id: string;
    name: string;
    bankName: string;
    currency: string;
    annualRateBps: number | null;
    /** How often the interest is paid; null for cash wallets and products without a choice. */
    yieldPayout: 'daily' | 'monthly' | null;
  }[];
  cashWallets: { id: string; name: string; currency: string }[];
  cards: {
    id: string;
    name: string;
    kind: 'debit' | 'credit';
    productId: string;
    currency: string;
    creditLimitCents: number | null;
  }[];
  transactions: {
    type: 'income' | 'expense';
    amountCents: number;
    currency: string;
    primaryAmountCents: number | null;
    productId: string | null;
    cashWalletId: string | null;
    cardId: string | null;
    occurredAt: Date;
  }[];
  transfers: {
    fromProductId: string | null;
    fromCashWalletId: string | null;
    toProductId: string | null;
    toCashWalletId: string | null;
    toCardId: string | null;
    sentAmountCents: number;
    sentCurrency: string;
    receivedAmountCents: number;
    receivedCurrency: string;
    costBasisCents: number | null;
    sentAt: Date;
    receivedAt: Date | null;
  }[];
  adjustments: {
    productId: string | null;
    cashWalletId: string | null;
    cardId: string | null;
    currency: string;
    /** The balance seen at `adjustedAt`; when absent, `deltaCents` is added as it is. */
    observedBalanceCents?: number | null;
    deltaCents: number;
    /** The balance's opening, decided when it was written: the past works back from it (D2). */
    isOpening?: boolean;
    /** Foreign card debt: the cost basis this adjustment leaves; without it, the average rate applies. */
    settledBasisCents?: number;
    adjustedAt: Date;
  }[];
};

/** A ledger as it stood at `at`: every movement dated after it is dropped. */
export type LedgerPoint = { at: Date } & Ledger;

export type CardDebt = {
  currency: string;
  amountCents: number;
  /** Purchase-day value in the card's currency; only for foreign currencies. */
  costBasisCents: number | null;
};

export type Balances = {
  accounts: {
    ref: SourceRef;
    name: string;
    bankName: string | null;
    currency: string;
    balanceCents: number;
    /** Effective annual rate of a product; null for cash wallets and products without one. */
    annualRateBps: number | null;
    /** How often the interest is paid; null for cash wallets and products without a choice. */
    yieldPayout: 'daily' | 'monthly' | null;
  }[];
  creditCards: {
    ref: SourceRef;
    name: string;
    currency: string;
    creditLimitCents: number | null;
    debts: CardDebt[];
    /** Debt in the card's currency plus the cost basis of foreign debt. */
    totalCents: number;
    availableCents: number | null;
  }[];
  inTransit: { currency: string; amountCents: number }[];
};

export function computeBalances(ledger: Ledger): Balances {
  return walk(ledger).balances;
}

/** What an adjustment did at its own instant. The basis only matters for foreign card debt. */
type AdjustmentEffect = { deltaCents: number; basisDeltaCents: number; settledBasisCents: number };

/** Every balance, and what each adjustment did when the whole ledger is replayed. */
export function walk(ledger: Ledger): {
  balances: Balances;
  effects: Map<Ledger['adjustments'][number], AdjustmentEffect>;
} {
  const replay = createReplay(ledger);
  replay.advanceTo(Infinity);
  return { balances: replay.snapshot(), effects: replay.effects };
}

type Movement =
  | { at: number; rank: 0; kind: 'transaction'; row: Ledger['transactions'][number] }
  | { at: number; rank: 0; kind: 'transferSent'; row: Ledger['transfers'][number]; index: number }
  | { at: number; rank: 0; kind: 'transferReceived'; row: Ledger['transfers'][number]; index: number }
  | { at: number; rank: 1; kind: 'adjustment'; row: Ledger['adjustments'][number] };

// The stable order puts charges and both legs of a transfer before adjustments at the same instant.
const sortMovements = (ledger: Ledger): Movement[] =>
  [
    ...ledger.transactions.map((row): Movement => ({
      at: row.occurredAt.getTime(),
      rank: 0,
      kind: 'transaction',
      row,
    })),
    ...ledger.transfers.map((row, index): Movement => ({
      at: row.sentAt.getTime(),
      rank: 0,
      kind: 'transferSent',
      row,
      index,
    })),
    ...ledger.transfers.flatMap((row, index): Movement[] =>
      row.receivedAt ? [{ at: row.receivedAt.getTime(), rank: 0, kind: 'transferReceived', row, index }] : [],
    ),
    ...ledger.adjustments.map((row): Movement => ({ at: row.adjustedAt.getTime(), rank: 1, kind: 'adjustment', row })),
  ].sort((a, b) => a.at - b.at || a.rank - b.rank);

function createReplay(ledger: Ledger, movements = sortMovements(ledger), historicalAt?: number) {
  type PendingSend = { order: number; amountCents: number };
  type PendingCurrency = { amountCents: number | null; sends: Map<number, PendingSend> };
  const effects = new Map<Ledger['adjustments'][number], AdjustmentEffect>();
  const balance = new Map<string, number>();
  const debt = new Map<string, Map<string, { units: number; basis: number }>>();
  const inTransit = new Map<string, PendingCurrency>();
  const cards = new Map(ledger.cards.map((c) => [c.id, c]));

  const addBalance = (ref: SourceRef, cents: number) =>
    balance.set(sourceKey(ref), (balance.get(sourceKey(ref)) ?? 0) + cents);
  const addDebt = (cardId: string, currency: string, units: number, basis: number) => {
    const perCurrency = debt.get(cardId) ?? new Map();
    const entry = perCurrency.get(currency) ?? { units: 0, basis: 0 };
    const nextUnits = entry.units + units;
    perCurrency.set(currency, { units: nextUnits, basis: nextUnits === 0 ? 0 : entry.basis + basis });
    debt.set(cardId, perCurrency);
  };
  // Movements on a debit card belong to its product's balance.
  const balanceRef = (row: {
    productId: string | null;
    cashWalletId: string | null;
    cardId: string | null;
  }): SourceRef | null => {
    if (row.productId) return { type: 'product', id: row.productId };
    if (row.cashWalletId) return { type: 'cash_wallet', id: row.cashWalletId };
    const owner = cards.get(row.cardId!);
    return owner?.kind === 'debit' ? { type: 'product', id: owner.productId } : null;
  };

  let next = 0;
  function apply(movement: Movement, order: number) {
    switch (movement.kind) {
      case 'transaction': {
        const t = movement.row;
        const sign = t.type === 'income' ? 1 : -1;
        const ref = balanceRef(t);
        if (ref) {
          addBalance(ref, sign * t.amountCents);
          break;
        }
        const owner = cards.get(t.cardId!);
        if (!owner) break;
        const foreign = t.currency !== owner.currency;
        addDebt(owner.id, t.currency, -sign * t.amountCents, foreign ? -sign * (t.primaryAmountCents ?? 0) : 0);
        break;
      }
      case 'transferSent': {
        const t = movement.row;
        const from: SourceRef = t.fromProductId
          ? { type: 'product', id: t.fromProductId }
          : { type: 'cash_wallet', id: t.fromCashWalletId! };
        addBalance(from, -t.sentAmountCents);
        if (!t.receivedAt || (historicalAt !== undefined && t.receivedAt.getTime() > movement.at)) {
          const pending: PendingCurrency = inTransit.get(t.sentCurrency) ?? { amountCents: 0, sends: new Map() };
          if (pending.amountCents !== null) {
            const sum = pending.amountCents + t.sentAmountCents;
            pending.amountCents = historicalAt !== undefined && !Number.isSafeInteger(sum) ? null : sum;
          }
          pending.sends.set(movement.index, { order, amountCents: t.sentAmountCents });
          inTransit.set(t.sentCurrency, pending);
        }
        break;
      }
      case 'transferReceived': {
        const t = movement.row;
        const sentAt = t.sentAt.getTime();
        if (historicalAt !== undefined && sentAt > movement.at && sentAt > historicalAt) break;
        const pending = inTransit.get(t.sentCurrency);
        if (pending?.sends.delete(movement.index)) {
          if (pending.amountCents !== null) pending.amountCents -= t.sentAmountCents;
          if (pending.sends.size === 0) inTransit.delete(t.sentCurrency);
        }
        if (t.toCardId) addDebt(t.toCardId, t.receivedCurrency, -t.receivedAmountCents, -(t.costBasisCents ?? 0));
        else
          addBalance(
            t.toProductId ? { type: 'product', id: t.toProductId } : { type: 'cash_wallet', id: t.toCashWalletId! },
            t.receivedAmountCents,
          );
        break;
      }
      case 'adjustment': {
        const a = movement.row;
        const ref = balanceRef(a);
        const entry = ref ? undefined : debt.get(a.cardId!)?.get(a.currency);
        // An adjustment records the balance seen at its instant (design D2). The difference is taken
        // from what the ledger holds now, not the stored delta: a movement imported later but dated
        // before the observation is already part of the balance that was seen, so it cannot count twice.
        const current = ref ? (balance.get(sourceKey(ref)) ?? 0) : (entry?.units ?? 0);
        const delta = a.observedBalanceCents == null ? a.deltaCents : a.observedBalanceCents - current;
        if (ref) {
          effects.set(a, { deltaCents: delta, basisDeltaCents: 0, settledBasisCents: 0 });
          addBalance(ref, delta);
          break;
        }
        const owner = cards.get(a.cardId!);
        // Foreign debt is valued at the average cost of the debt outstanding at this instant; with no
        // debt in that currency there is no rate, so the units stay in their own currency and out of the
        // card total. The running total already holds every earlier adjustment.
        const averageBasis =
          owner && a.currency !== owner.currency && entry && entry.units !== 0
            ? adjustmentBasis(delta, entry.units, entry.basis)
            : 0;
        const previousBasis = entry?.basis ?? 0;
        const basis = a.settledBasisCents === undefined ? averageBasis : a.settledBasisCents - previousBasis;
        effects.set(a, { deltaCents: delta, basisDeltaCents: basis, settledBasisCents: previousBasis + basis });
        addDebt(a.cardId!, a.currency, delta, basis);
        break;
      }
    }
  }

  const snapshot = (): Balances => ({
    accounts: [
      ...ledger.products.map((p) => ({
        ref: { type: 'product' as const, id: p.id },
        name: p.name,
        bankName: p.bankName,
        currency: p.currency,
        annualRateBps: p.annualRateBps,
        yieldPayout: p.yieldPayout,
      })),
      ...ledger.cashWallets.map((w) => ({
        ref: { type: 'cash_wallet' as const, id: w.id },
        name: w.name,
        bankName: null,
        currency: w.currency,
        annualRateBps: null,
        yieldPayout: null,
      })),
    ].map((account) => ({ ...account, balanceCents: balance.get(sourceKey(account.ref)) ?? 0 })),

    creditCards: ledger.cards
      .filter((c) => c.kind === 'credit')
      .map((c) => {
        const perCurrency = debt.get(c.id) ?? new Map<string, { units: number; basis: number }>();
        const debts: CardDebt[] = [...perCurrency]
          .filter(([, entry]) => entry.units !== 0)
          .map(([currency, entry]) => ({
            currency,
            amountCents: entry.units,
            costBasisCents: currency === c.currency ? null : entry.basis,
          }));
        const totalCents = debts.reduce((sum, d) => sum + (d.costBasisCents ?? d.amountCents), 0);
        return {
          ref: { type: 'card' as const, id: c.id },
          name: c.name,
          currency: c.currency,
          creditLimitCents: c.creditLimitCents,
          debts,
          totalCents,
          availableCents: c.creditLimitCents === null ? null : c.creditLimitCents - totalCents,
        };
      }),

    // The old as-of walk ordered currencies by the first send still in transit at that point.
    inTransit: [...inTransit]
      .map(([currency, { amountCents, sends }]) => ({
        currency,
        // Outside the safe integer range, subtracting a settled send cannot undo rounding.
        amountCents: amountCents ?? [...sends.values()].reduce((sum, send) => sum + send.amountCents, 0),
        firstSend: sends.values().next().value!.order,
      }))
      .sort((a, b) => a.firstSend - b.firstSend)
      .map(({ currency, amountCents }) => ({ currency, amountCents })),
  });
  return {
    effects,
    snapshot,
    advanceTo(at: number) {
      while (next < movements.length && !(movements[next]!.at > at)) {
        const order = next++;
        apply(movements[order]!, order);
      }
    },
  };
}

/**
 * The same ledger seen from `at`: movements after that instant are dropped, then the same rules run.
 * A movement counts from its own date, so nothing is rounded to a month here (design D1).
 */
export function computeBalancesAt(ledger: LedgerPoint): Balances {
  const before = ledger.at.getTime();
  const onTime = (date: Date | null) => date !== null && date.getTime() <= before;
  return computeBalances({
    ...ledger,
    transactions: ledger.transactions.filter((t) => onTime(t.occurredAt)),
    // Sent and received are two dates: money in transit has left the origin but not reached the destination.
    transfers: ledger.transfers
      .filter((t) => onTime(t.sentAt))
      .map((t) => ({ ...t, receivedAt: onTime(t.receivedAt) ? t.receivedAt : null })),
    adjustments: ledger.adjustments.filter((a) => onTime(a.adjustedAt)),
  });
}

/** Snapshots in ascending date order, applying each movement only once. */
export function computeBalanceSeries(ledger: Ledger, dates: readonly Date[]): Balances[] {
  if (dates.length === 0) return [];
  const movements = sortMovements(ledger);
  const reversedSends = movements.flatMap((m) =>
    m.kind === 'transferSent' && m.row.receivedAt && m.row.receivedAt < m.row.sentAt ? [m.at] : [],
  );
  let nextReversed = 0;
  let replay = createReplay(ledger, movements, -Infinity);
  return dates.map((date) => {
    const at = date.getTime();
    // Editing a sent date can put it after receipt. Once eligible, that receipt can change an
    // earlier adjustment. Restart from the already-sorted movements only at such cutoffs.
    if (nextReversed < reversedSends.length && reversedSends[nextReversed]! <= at) {
      while (nextReversed < reversedSends.length && reversedSends[nextReversed]! <= at) nextReversed++;
      replay = createReplay(ledger, movements, at);
    }
    replay.advanceTo(at);
    return replay.snapshot();
  });
}

/**
 * The same ledger with the corrections recorded at or after `from` moved to the instant before it. An
 * adjustment fixes the books at the moment it is observed (design D2); it is not money moving that
 * day, so a history rebuilt from this ledger does not show a step the accounts never had. A moved
 * one carries the difference it made at its own instant: its observed balance belongs to that instant.
 */
export function adjustmentsFrom(ledger: Ledger, from: Date): Ledger {
  const { effects } = walk(ledger);
  const before = new Date(from.getTime() - 1);
  return {
    ...ledger,
    adjustments: ledger.adjustments.map((a) =>
      a.adjustedAt.getTime() >= from.getTime()
        ? {
            ...a,
            observedBalanceCents: null,
            deltaCents: effects.get(a)?.deltaCents ?? a.deltaCents,
            adjustedAt: before,
          }
        : a,
    ),
  };
}

/**
 * The last instant of each of the last `months` calendar months (UTC), oldest first, with `now` for
 * the current one: the current month has no end yet.
 */
export function monthEnds(months: number, now: Date): Date[] {
  const ends: Date[] = [];
  for (let back = months - 1; back >= 0; back--) {
    ends.push(back === 0 ? now : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 1) - 1));
  }
  return ends;
}

/** Assets (product and cash balances) and liabilities (card debt) per currency, like the overview. */
export function assetsAndLiabilities(balances: Balances) {
  const totals = new Map<string, { assetsCents: number; liabilitiesCents: number }>();
  const entry = (currency: string) =>
    totals.get(currency) ?? totals.set(currency, { assetsCents: 0, liabilitiesCents: 0 }).get(currency)!;
  for (const account of balances.accounts) entry(account.currency).assetsCents += account.balanceCents;
  // A card's debt counts in the card's currency, like its statement (foreign charges at purchase-day cost).
  for (const card of balances.creditCards) entry(card.currency).liabilitiesCents += card.totalCents;
  return [...totals].map(([currency, total]) => ({ currency, ...total }));
}

/** Outstanding units and cost basis of one currency of a card's debt (zero when there is none). */
export function cardDebtOf(balances: Balances, cardId: string, currency: string) {
  const debtEntry = balances.creditCards.find((c) => c.ref.id === cardId)?.debts.find((d) => d.currency === currency);
  return { units: debtEntry?.amountCents ?? 0, basis: debtEntry?.costBasisCents ?? debtEntry?.amountCents ?? 0 };
}

/** Current balance of a product or cash wallet, or the debt of a card in one currency. */
export function currentBalanceOf(balances: Balances, ref: SourceRef, currency: string) {
  if (ref.type === 'card') return cardDebtOf(balances, ref.id, currency).units;
  return balances.accounts.find((a) => sourceKey(a.ref) === sourceKey(ref))?.balanceCents ?? 0;
}
