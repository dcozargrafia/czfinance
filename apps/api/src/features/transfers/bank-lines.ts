import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema';
import { transfer } from './transfer.schema';

/**
 * The bank's line of one side of a transfer, as its statement brought it. The transfer keeps its own
 * amounts and dates: this is only what recognises the line again (#242). The bank's id is not here but
 * in `bank_charge_ids`, its one place.
 */
const bankLine = z.object({
  side: z.enum(['from', 'to']),
  /** The bank's calendar day, YYYY-MM-DD. */
  day: z.string(),
  amountCents: z.number().int().positive(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  /** Its id is in `bank_charge_ids`, so another id is another movement, however alike they look. */
  hasBankId: z.boolean(),
  /** The inbox made the transfer out of this line, so undoing it leaves nothing; without it the user recorded the transfer. */
  booked: z.boolean(),
});

export type BankLine = z.infer<typeof bankLine>;

export const parseBankLines = (stored: string | null): BankLine[] =>
  stored ? z.array(bankLine).parse(JSON.parse(stored)) : [];

/** The side of the transfer a line is: money leaves the origin and arrives at the destination. */
export const lineSide = (type: 'income' | 'expense'): BankLine['side'] => (type === 'expense' ? 'from' : 'to');

type InboxRow = {
  type: 'income' | 'expense';
  bookedOn: string;
  amountCents: number;
  title: string | null;
  description: string | null;
};

/** The line of an inbox row, which always has the bank's id. */
export const inboxLine = (row: InboxRow, booked: boolean): BankLine => ({
  side: lineSide(row.type),
  day: row.bookedOn,
  amountCents: row.amountCents,
  title: row.title,
  description: row.description,
  hasBankId: true,
  booked,
});

/**
 * The lines left after an edit: one of an account the transfer no longer touches is not its line any more.
 * Worked out in the update itself, so a line that joined since the edit read the transfer is kept.
 */
export const linesWithout = (sides: BankLine['side'][]) => sql`(
  select nullif(json_group_array(json(line.value)), '[]') from json_each(${transfer.bankLines}) as line
  where line.value ->> 'side' not in (select value from json_each(${JSON.stringify(sides)}))
)`;

/** Whether the inbox booked the transfer, rather than joining a charge to one recorded by hand. */
export const isBookedByInbox = (stored: string | null) => parseBankLines(stored).some((line) => line.booked);

/** Whether a movement came from a statement or a bank: one typed by hand has neither text nor id. */
export const isFromBank = ({
  externalId,
  statementTitle,
}: {
  externalId: string | null;
  statementTitle: string | null;
}) => externalId !== null || statementTitle !== null;

/**
 * Whether a side of the transfer of the query already has its bank's line: one that joined it, or the
 * movement it was converted from, unless the user had typed that one by hand (`isFromBank`).
 */
export const sideTaken = (side: BankLine['side'] | SQL) => sql`(
  exists (select 1 from json_each(${transfer.bankLines}) as line where line.value ->> 'side' = ${side})
  or exists (
    select 1 from json_each(${transfer.convertedFrom}, '$.movements') as movement
    where case movement.value ->> 'type' when 'expense' then 'from' else 'to' end = ${side}
      and coalesce(movement.value ->> 'externalId', movement.value ->> 'statementTitle') is not null
  )
)`;

/**
 * What a line changes in its transfer. An arrival in transit is received on the bank's day: never before
 * the money left, and after any balance the user wrote down there that day, which did not have it yet.
 */
export const joinedFields = (line: BankLine, externalId: string | null, day: { start: Date; end: Date }) => ({
  bankLines: sql`json_insert(coalesce(${transfer.bankLines}, '[]'), '$[#]', json(${JSON.stringify(line)}))`,
  ...(externalId && {
    bankChargeIds: sql`json_insert(coalesce(${transfer.bankChargeIds}, '[]'), '$[#]', ${externalId})`,
  }),
  ...(line.side === 'to' && {
    receivedAt: sql`coalesce(${transfer.receivedAt}, max(${transfer.sentAt}, ${day.start.getTime()}, coalesce((
      select max(${balanceAdjustment.adjustedAt}) + 1 from ${balanceAdjustment}
      where ${balanceAdjustment.userId} = ${transfer.userId}
        and coalesce(${balanceAdjustment.productId}, ${balanceAdjustment.cashWalletId}, ${balanceAdjustment.cardId})
          = coalesce(${transfer.toProductId}, ${transfer.toCashWalletId}, ${transfer.toCardId})
        and ${balanceAdjustment.adjustedAt} >= ${day.start.getTime()} and ${balanceAdjustment.adjustedAt} < ${day.end.getTime()}
    ), 0)))`,
  }),
});
