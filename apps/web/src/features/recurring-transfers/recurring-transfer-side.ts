import type { SourceRef } from '#/features/accounts/sources';

/** One side of a recurring transfer: a product or cash wallet, never a card (S3). */
export function recurringTransferSide(ref: SourceRef): { type: 'product' | 'cash_wallet'; id: string } | undefined {
  return ref.type === 'card' ? undefined : { type: ref.type, id: ref.id };
}
