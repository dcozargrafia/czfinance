/** What decides the actions of a transfer, as the API returns it. */
type TransferOrigin = { converted: boolean; fromInbox: boolean; bankCharges: { lost: number } };

/**
 * What can be done with a transfer besides editing it. One closed side is enough to keep it: only its
 * note still changes (D17).
 */
export function transferActions({ converted, fromInbox, bankCharges }: TransferOrigin, closed: boolean) {
  return {
    /** Undo puts back what the transfer absorbed: its movements, or its inbox rows (S5). */
    undo: !closed && (converted || fromInbox),
    /** Undo asks nothing, except when a bank of an inbox transfer is gone and half of it would not come back (#220). */
    undoAsks: fromInbox && bankCharges.lost > 0,
    /** An inbox transfer has no movements to hand back, so Delete would lose its rows (S5). */
    remove: !closed && !fromInbox,
  };
}
