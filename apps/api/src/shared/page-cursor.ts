import { sql, type SQL } from 'drizzle-orm';
import type { AnySQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';

/** Where a page ended: the instant of its last row, and the SQLite rowid that tells apart the rows sharing it. */
type Position = { at: Date; rowId: number };

export const pageCursor = z
  .string()
  .regex(/^-?\d{1,15}_\d{1,15}$/)
  .describe('nextCursor of the previous page; keep the same filters');

const toCursor = ({ at, rowId }: Position) => `${at.getTime()}_${rowId}`;

/**
 * Imports give many rows the same instant, so the date alone cannot say where a page ended. The rowid
 * breaks the tie: it is unique, the last row saved comes first, and every index already ends in it.
 * The ids cannot do it as well: they are random, and would shuffle a day.
 */
export const rowIdOf = (table: SQLiteTable): SQL<number> => sql<number>`${table}.rowid`;

/** The rows that come after the cursor when the list goes newest first. */
export const afterCursor = (at: AnySQLiteColumn, table: SQLiteTable, cursor?: string): SQL | undefined => {
  if (!cursor) return undefined;
  const [instant, rowId] = cursor.split('_').map(Number);
  return sql`(${at}, ${rowIdOf(table)}) < (${instant}, ${rowId})`;
};

/** Cuts the page out of a read of `limit + 1` rows: the extra one only says that there are more. */
export function cutPage<Row>(rows: Row[], limit: number, positionOf: (row: Row) => Position) {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { page, nextCursor: last && rows.length > limit ? toCursor(positionOf(last)) : null };
}
