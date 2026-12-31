import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { sourceKey } from '../../shared/source-key';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { card, cashWallet, product } from './account.schema';
import type { ResolvedSource, SourceRef } from './source';

type Touched = {
  /** The sources a write leaves money on. */
  sources?: SourceRef[];
  /** Movements and transfers it changes or removes: they count by the sources they are on now. */
  transactionIds?: string[];
  transferIds?: string[];
};

const listed = (values: string[]) => sql`(select value from json_each(${JSON.stringify(values)}))`;

/**
 * Every key a row's source columns can give: `product:<id>`, `cash_wallet:<id>` or `card:<id>`, and null
 * for an empty column. One term however many columns, because D1 takes at most 5 in a compound SELECT and
 * the guard may name sources, movements and transfers at once.
 */
const keysOf = (columns: [type: SourceRef['type'], column: SQL][], table: SQL, where: SQL) => {
  const keys = columns.map(([type, column]) => sql`${sql.raw(`'${type}:'`)} || ${column}`);
  return sql`select source.value from ${table}, json_each(json_array(${sql.join(keys, sql`, `)})) as source where ${where}`;
};

/**
 * A statement that fails its whole batch with `source_closed` when a write touches a closed account,
 * wallet or card. It goes FIRST in the batch, so it sees each row where it is before the write.
 *
 * Checking before the batch is not enough: an account can be closed between that read and the write,
 * and would end up closed with money on it (design D17). SQLite raises from a plain statement only on
 * an error of its own, so the path it reads is not a valid one when something is closed; `asAppError`
 * turns that failure into the code.
 */
export function openSourcesGuard(db: Db, userId: string, { sources, transactionIds, transferIds }: Touched) {
  const touched: SQL[] = [];
  if (sources?.length) touched.push(sql`select value from json_each(${JSON.stringify(sources.map(sourceKey))})`);
  if (transactionIds?.length)
    touched.push(
      keysOf(
        [
          ['product', sql`${transaction.productId}`],
          ['cash_wallet', sql`${transaction.cashWalletId}`],
          ['card', sql`${transaction.cardId}`],
        ],
        sql`${transaction}`,
        sql`${transaction.userId} = ${userId} and ${transaction.id} in ${listed(transactionIds)}`,
      ),
    );
  if (transferIds?.length)
    touched.push(
      keysOf(
        [
          ['product', sql`${transfer.fromProductId}`],
          ['cash_wallet', sql`${transfer.fromCashWalletId}`],
          ['product', sql`${transfer.toProductId}`],
          ['cash_wallet', sql`${transfer.toCashWalletId}`],
          ['card', sql`${transfer.toCardId}`],
        ],
        sql`${transfer}`,
        sql`${transfer.userId} = ${userId} and ${transfer.id} in ${listed(transferIds)}`,
      ),
    );
  const closed = sql`
    select 'product:' || ${product.id} from ${product} where ${product.userId} = ${userId} and ${product.closedAt} is not null
    union all
    select 'cash_wallet:' || ${cashWallet.id} from ${cashWallet} where ${cashWallet.userId} = ${userId} and ${cashWallet.closedAt} is not null
    union all
    select 'card:' || ${card.id} from ${card} where ${card.userId} = ${userId} and ${card.closedAt} is not null`;
  const verdict = sql`(
    with touched (key) as (${touched.length ? sql.join(touched, sql` union all `) : sql`select null`}),
      closed (key) as (${closed})
    select json_extract('{}', case when exists (
      select 1 from touched join closed on closed.key = touched.key
    ) then 'source_closed' else '$' end)
  )`;
  // A select builder, not `db.run(sql)`: Drizzle cannot bind the parameters of a raw one inside a D1 batch.
  return db.select({ verdict }).from(sql`(select 1)`);
}

/** The guard for a batch written with D1's own client. */
export const openSourcesGuardSql = (db: Db, userId: string, touched: Touched): { sql: string; params: unknown[] } =>
  openSourcesGuard(db, userId, touched).toSQL();

/** The early answer, for a preview or a call that writes elsewhere first; the guard is what protects the write. */
export function assertSourceOpen(source: ResolvedSource) {
  if (source.closedAt) throw new AppError('source_closed', 409);
}
