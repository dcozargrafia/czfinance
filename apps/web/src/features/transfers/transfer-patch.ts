import type { SourceRef } from '#/features/accounts/sources';
import { changedFields } from '#/shared/changed-fields';
import { isoToDay, movementDayToIso } from '#/shared/dates';
import type { Transfer, TransferPatch } from './transfers-api';

/** What the form holds when it is saved. */
export type TransferFormValues = {
  from: { type: 'product' | 'cash_wallet'; id: string };
  to: SourceRef;
  amount: number;
  /** Only when the two currencies differ. */
  receivedAmount: number | undefined;
  /** Only for a card payment. */
  debtCurrency: string | undefined;
  fee: number | null;
  note: string | null;
  day: string;
  inTransit: boolean;
};

/** The day a transfer arrived when that was not the moment it left; it cannot leave after it. */
export const arrivedApart = ({ sentAt, receivedAt }: Pick<Transfer, 'sentAt' | 'receivedAt'>) =>
  receivedAt && receivedAt !== sentAt ? receivedAt : null;

/** The fields to send for an edit. */
export function transferPatch(transfer: Transfer, values: TransferFormValues): TransferPatch {
  const { note, day, inTransit, ...money } = values;
  const moved = changedFields(
    {
      from: { type: transfer.from.type, id: transfer.from.id },
      to: { type: transfer.to.type, id: transfer.to.id },
      amount: transfer.sentAmount,
      receivedAmount: transfer.receivedCurrency === transfer.sentCurrency ? undefined : transfer.receivedAmount,
      debtCurrency: transfer.to.type === 'card' ? transfer.receivedCurrency : undefined,
      fee: transfer.fee,
    },
    money,
  );
  const patch: TransferPatch = {
    // One of them alone may not make sense with the rest as it was: a new account can bring a new currency.
    ...(Object.keys(moved).length > 0 ? money : {}),
    ...changedFields({ note: transfer.note, inTransit: transfer.receivedAt === null }, { note, inTransit }),
  };
  if (day !== isoToDay(transfer.sentAt)) {
    const sentAt = movementDayToIso(day);
    const arrival = arrivedApart(transfer);
    // On the day it arrived the form only knows the day, so the hour it sends must not pass the arrival.
    patch.sentAt = arrival && day === isoToDay(arrival) && sentAt > arrival ? arrival : sentAt;
  }
  return patch;
}
