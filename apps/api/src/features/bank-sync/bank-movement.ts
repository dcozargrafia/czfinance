import { moneyAmount, toCents } from '../../shared/money';
import { DESCRIPTION_MAX, TITLE_MAX } from '../transactions/create-transaction';
import type { ProviderTransaction } from './enable-banking-client';

/** One fetched movement, in the form the inbox row is written in. */
export type SyncMovement = {
  externalId: string;
  type: 'income' | 'expense';
  amountCents: number;
  bookedOn: string;
  title: string | null;
  /** The whole text, only when `title` had to cut it. */
  statementFullText: string | null;
  description: string | null;
};

/** The movements a fetch leaves out, by reason: counted in the sync log, never stored. */
export type SkippedMovements = { notBooked: number; withoutId: number; otherCurrency: number; unusable: number };

export type MappedMovements = {
  movements: SyncMovement[];
  skipped: SkippedMovements;
  /** The newest booked day seen, skipped rows included: what the link's window advances to. */
  bookedThrough: string | null;
};

/** A provider text field: the joined remittance lines, or a name, as one trimmed line or nothing. */
const line = (value: string | string[] | null | undefined) => {
  const joined = (Array.isArray(value) ? value.join(' ') : value)?.trim();
  return joined ? joined : null;
};

const characters = new Intl.Segmenter();

/** The start of a text, up to `max` and never through the middle of a character: an emoji or an accent can take several. */
const upTo = (text: string, max: number) =>
  text.length > max ? text.slice(0, characters.segment(text).containing(max)!.index) : text;

/**
 * Maps one page of provider movements to what the inbox stores (design "Mapping a bank row"):
 * `CRDT` is income and `DBIT` is an expense, the decimal amount becomes positive cents, the booking
 * day is kept as a calendar date, the remittance lines are the title (and the full text, when a title
 * has no room for them) and the creditor or debtor name the description. Only `BOOK` movements are kept: a pending one is not money yet. A movement with
 * no id is dropped rather than identified by a hash of its day, amount and text, because a real
 * account has the same amount twice on the same day (seven such pairs in 90 days of one account).
 * Pure: no D1 and no clock, so the rules test on their own.
 */
export function mapMovements(entries: ProviderTransaction[], currency: string): MappedMovements {
  const movements: SyncMovement[] = [];
  const skipped: SkippedMovements = { notBooked: 0, withoutId: 0, otherCurrency: 0, unusable: 0 };
  let bookedThrough: string | null = null;

  for (const entry of entries) {
    if (entry.status !== 'BOOK') {
      skipped.notBooked += 1;
      continue;
    }
    const bookedOn = entry.booking_date?.trim() ?? null;
    if (bookedOn && (!bookedThrough || bookedOn > bookedThrough)) bookedThrough = bookedOn;

    const externalId = entry.entry_reference?.trim() || entry.transaction_id?.trim() || null;
    if (!externalId) {
      skipped.withoutId += 1;
      continue;
    }
    const amount = Number(entry.transaction_amount?.amount);
    const paysWith = entry.credit_debit_indicator;
    // The direction and the day are what the row is, and the amount is validated as a money amount
    // (one or two decimals: Santander sends `999.9`), so no row is stored with a guessed sign.
    if (!bookedOn || !moneyAmount.safeParse(amount).success || (paysWith !== 'CRDT' && paysWith !== 'DBIT')) {
      skipped.unusable += 1;
      continue;
    }
    const rowCurrency = entry.transaction_amount?.currency;
    if (rowCurrency && rowCurrency !== currency) {
      skipped.otherCurrency += 1;
      continue;
    }
    const text = line(entry.remittance_information);
    movements.push({
      externalId,
      type: paysWith === 'CRDT' ? 'income' : 'expense',
      amountCents: toCents(amount),
      bookedOn,
      title: text?.slice(0, TITLE_MAX) ?? null,
      statementFullText: text && text.length > TITLE_MAX ? upTo(text, DESCRIPTION_MAX) : null,
      description: (line(entry.creditor?.name) ?? line(entry.debtor?.name))?.slice(0, DESCRIPTION_MAX) ?? null,
    });
  }
  return { movements, skipped, bookedThrough };
}
