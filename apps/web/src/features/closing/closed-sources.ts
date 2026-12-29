import type { AccountsTree } from '#/features/accounts/accounts-api';
import type { SourceRef } from '#/features/accounts/sources';

export type ClosedSource = {
  ref: SourceRef;
  name: string;
  /** Null for a cash wallet. */
  bankName: string | null;
  closedAt: string;
  /** Its cards and pockets, closed too: they reopen with it or after it, so they hang under it. */
  children: { ref: SourceRef; name: string; closedAt: string }[];
};

type Row = { id: string; name: string; closedAt: string | null };

const closedRows = (type: SourceRef['type'], rows: Row[]) =>
  rows.flatMap(({ id, name, closedAt }) => (closedAt ? [{ ref: { type, id }, name, closedAt }] : []));

/** Every closed source: under its account when that one is closed too, on its own when it closed alone. */
export function closedSources(tree: AccountsTree): ClosedSource[] {
  const inBanks = tree.banks.flatMap((bank) =>
    bank.accounts
      .flatMap((account) => account.products)
      .flatMap((product): ClosedSource[] => {
        const children = [...closedRows('product', product.pockets), ...closedRows('card', product.cards)];
        const [own] = closedRows('product', [product]);
        return own
          ? [{ ...own, bankName: bank.name, children }]
          : children.map((child) => ({ ...child, bankName: bank.name, children: [] }));
      }),
  );
  const wallets = closedRows('cash_wallet', tree.cashWallets);
  return [...inBanks, ...wallets.map((wallet) => ({ ...wallet, bankName: null, children: [] }))];
}

/** The tree without what is closed. A bank left with nothing open goes too, not one that never had an account. */
export function openTree(tree: AccountsTree): AccountsTree {
  const banks = tree.banks.flatMap((bank) => {
    const accounts = bank.accounts.flatMap((account) => {
      const products = account.products
        .filter((product) => !product.closedAt)
        .map((product) => ({
          ...product,
          pockets: product.pockets.filter((pocket) => !pocket.closedAt),
          cards: product.cards.filter((card) => !card.closedAt),
        }));
      return products.length === 0 && account.products.length > 0 ? [] : [{ ...account, products }];
    });
    return accounts.length === 0 && bank.accounts.length > 0 ? [] : [{ ...bank, accounts }];
  });
  return { ...tree, banks, cashWallets: tree.cashWallets.filter((wallet) => !wallet.closedAt) };
}
