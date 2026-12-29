import { sql } from 'drizzle-orm';
import { transfer } from '../transfers/transfer.schema';

/**
 * The bank charges inside the user's converted transfers, as a subquery of (`transfer_id`, `external_id`).
 *
 * Converting deletes the movement, so its bank id is no longer in `transaction`: only the transfer
 * remembers it, in the JSON of `converted_from` (`transfers/converted-movements.ts`). Whatever asks
 * "is this charge in the ledger?" has to look at `heldCharges` too, or the money counts twice.
 */
export const convertedCharges = (userId: string) => sql`(
  select ${transfer.id} as transfer_id, movement.value ->> 'externalId' as external_id
  from ${transfer}, json_each(${transfer.convertedFrom}, '$.movements') as movement
  where ${transfer.userId} = ${userId} and movement.value ->> 'externalId' is not null
)`;

/**
 * The bank charges the inbox booked straight into a transfer, in the same shape. Their inbox rows point at
 * the transfer too, but those go with the bank's connection and these ids stay (#220).
 */
export const bookedCharges = (userId: string) => sql`(
  select ${transfer.id} as transfer_id, charge.value as external_id
  from ${transfer}, json_each(${transfer.bankChargeIds}) as charge
  where ${transfer.userId} = ${userId}
)`;

/** Every bank charge a transfer of the user counts, however it got there. */
export const heldCharges = (userId: string) => sql`(
  select transfer_id, external_id from ${convertedCharges(userId)}
  union all
  select transfer_id, external_id from ${bookedCharges(userId)}
)`;
