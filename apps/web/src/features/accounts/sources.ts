import { useMemo } from 'react';
import { m } from '#/shared/i18n';
import { useAccounts } from './accounts-api';
import { useBalances } from './balances-api';

export type SourceRef = { type: 'product' | 'cash_wallet' | 'card'; id: string };

export const sourceKey = (ref: SourceRef) => `${ref.type}:${ref.id}`;

export type SourceOption = {
  key: string;
  ref: SourceRef;
  label: string;
  /** Optgroup label: the bank, or "Cash". */
  group: string;
  currency: string;
  cardKind: 'debit' | 'credit' | null;
  /** Closed: it keeps its history and takes no movement. */
  closed: boolean;
  /** Null when it has none of its own, and when the balances did not load: unknown is never 0. */
  balance: number | null;
  debt: number | null;
};

/** Every source of the user, closed ones included: to name one, or to filter by it. A form that moves money takes `useOpenSources`. */
export function useSources() {
  const accounts = useAccounts();
  const balances = useBalances();

  const sources = useMemo<SourceOption[]>(() => {
    const tree = accounts.data;
    if (!tree) return [];
    const balanceByKey = new Map(balances.data?.accounts.map((a) => [sourceKey(a.ref), a.balance]) ?? []);
    const debtByKey = new Map(balances.data?.creditCards.map((c) => [sourceKey(c.ref), c.total]) ?? []);
    const balanceOf = (ref: SourceRef) => (balances.data ? (balanceByKey.get(sourceKey(ref)) ?? 0) : null);
    const debtOf = (ref: SourceRef) => (balances.data ? (debtByKey.get(sourceKey(ref)) ?? 0) : null);
    const options: SourceOption[] = [];

    for (const bank of tree.banks) {
      for (const account of bank.accounts) {
        for (const product of account.products) {
          const ref: SourceRef = { type: 'product', id: product.id };
          options.push({
            key: sourceKey(ref),
            ref,
            label: product.name,
            group: bank.name,
            currency: product.currency,
            cardKind: null,
            closed: Boolean(product.closedAt),
            balance: balanceOf(ref),
            debt: null,
          });
          // A pocket is a source like its parent: money can move in and out of it (design D14).
          for (const pocket of product.pockets) {
            const pocketRef: SourceRef = { type: 'product', id: pocket.id };
            options.push({
              key: sourceKey(pocketRef),
              ref: pocketRef,
              label: pocket.name,
              group: bank.name,
              currency: pocket.currency,
              cardKind: null,
              closed: Boolean(pocket.closedAt),
              balance: balanceOf(pocketRef),
              debt: null,
            });
          }
          for (const card of product.cards) {
            const cardRef: SourceRef = { type: 'card', id: card.id };
            options.push({
              key: sourceKey(cardRef),
              ref: cardRef,
              label: `${card.name} · ${card.kind === 'credit' ? m.card_credit() : m.card_debit()}`,
              group: bank.name,
              currency: product.currency,
              cardKind: card.kind,
              closed: Boolean(card.closedAt),
              balance: null,
              debt: debtOf(cardRef),
            });
          }
        }
      }
    }
    for (const wallet of tree.cashWallets) {
      const ref: SourceRef = { type: 'cash_wallet', id: wallet.id };
      options.push({
        key: sourceKey(ref),
        ref,
        label: wallet.name,
        group: m.label_cash(),
        currency: wallet.currency,
        cardKind: null,
        closed: Boolean(wallet.closedAt),
        balance: balanceOf(ref),
        debt: null,
      });
    }
    return options;
  }, [accounts.data, balances.data]);

  return { sources, queries: [accounts, balances] };
}

/**
 * The sources a form can move money with. `keep` holds the keys an edited row already has, so its form
 * still names a source that is closed.
 */
export function useOpenSources(keep: readonly string[] = []) {
  const { sources, queries } = useSources();
  return { sources: sources.filter((source) => !source.closed || keep.includes(source.key)), queries };
}

export const findSource = (sources: SourceOption[], key: string) => sources.find((source) => source.key === key);

/** Products and cash wallets only: a transfer origin can never be a card. */
export const cashAndProducts = (sources: SourceOption[]) => sources.filter((s) => s.ref.type !== 'card');

/** Products, cash wallets, and credit cards: destinations for a transfer. */
export const transferDestinations = (sources: SourceOption[]) =>
  sources.filter((s) => s.ref.type !== 'card' || s.cardKind === 'credit');

/** The picker's options without the account the money already sits on: the other side is another one. */
export function withoutSource(options: SourceOption[], own: SourceRef | null): SourceOption[] {
  if (!own) return options;
  const ownKey = sourceKey(own);
  return options.filter((option) => option.key !== ownKey);
}
