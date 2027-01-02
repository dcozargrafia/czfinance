import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { category } from '../categories/category.schema';
import { categoryName, systemCategoryId } from '../categories/system-categories';
import { countedType } from './counted-movement';
import { chunks } from './recorded-movements';

export type ResolvedCategory = { id: string; name: string };

/**
 * The category each row is booked in, in row order: the one it names, else the system "Other
 * expenses" / "Other income", created on first use and translated on read.
 */
export async function categoriesOf(
  db: Db,
  userId: string,
  locale: Locale,
  rows: { type: 'income' | 'expense'; refund: boolean; categoryId?: string }[],
  others: Map<'income' | 'expense', ResolvedCategory> = new Map(),
) {
  const chosen = [...new Set(rows.flatMap((row) => (row.categoryId ? [row.categoryId] : [])))];
  // One of D1's 100 binds is reserved for the owner.
  const found = await Promise.all(
    chunks(chosen, 99).map((ids) =>
      db
        .select({ id: category.id, kind: category.kind, name: category.name, systemKey: category.systemKey })
        .from(category)
        .where(and(eq(category.userId, userId), inArray(category.id, ids))),
    ),
  );
  const byId = new Map(found.flat().map((row) => [row.id, row]));

  const resolved: ResolvedCategory[] = [];
  for (const row of rows) {
    if (row.categoryId) {
      const picked = byId.get(row.categoryId);
      if (!picked) throw new AppError('category_not_found', 404);
      if (picked.kind !== countedType(row)) throw new AppError('category_kind_mismatch');
      resolved.push({ id: picked.id, name: categoryName(picked, locale) });
      continue;
    }
    const kind = countedType(row);
    let other = others.get(kind);
    if (!other) {
      const key = kind === 'income' ? 'other_income' : 'other_expense';
      other = {
        id: await systemCategoryId(db, userId, key),
        name: categoryName({ name: null, systemKey: key }, locale),
      };
      others.set(kind, other);
    }
    resolved.push(other);
  }
  return resolved;
}
