/** One side of a transfer, as the API returns it. */
export type TransferSide = {
  type: 'product' | 'cash_wallet' | 'card';
  id: string;
  name: string;
  bankName: string | null;
  last4: string | null;
};

/** The name with its digits, which a line break never leaves alone. */
const withDigits = ({ name, last4 }: TransferSide) => (last4 ? `${name} ••••\u00a0${last4}` : name);

/** The account of a side in full: "Bancolombia · Principal •••• 9845". A cash wallet is its name alone. */
export function transferSideLabel(side: TransferSide): string {
  return side.bankName ? `${side.bankName} · ${withDigits(side)}` : withDigits(side);
}

/**
 * What a row shows of the two sides. Between banks the bank leads and the accounts are the detail.
 * Inside one bank the bank tells nothing apart, so the accounts lead and it is the detail (#254).
 */
export function transferRoute(from: TransferSide, to: TransferSide): { from: string; to: string; detail: string[] } {
  if (from.bankName !== null && from.bankName === to.bankName) {
    // Two accounts of one bank can share a name: then only the digits tell them apart.
    const label = (side: TransferSide) => (from.name === to.name ? withDigits(side) : side.name);
    return { from: label(from), to: label(to), detail: [from.bankName] };
  }
  return {
    from: from.bankName ?? from.name,
    to: to.bankName ?? to.name,
    // A side without a bank already leads with its name.
    detail: [from, to].flatMap((side) => (side.bankName ? [side.name] : [])),
  };
}
