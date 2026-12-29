import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { asAppError } = await import('../../shared/errors.ts');

export { USER_ID };
export const PRODUCT = { type: 'product', id: 'product-1' } as const;
export const CARD = { type: 'card', id: 'card-1' } as const;
export const DEBIT = { type: 'card', id: 'debit-1' } as const;
export const OTHER = { type: 'product', id: 'product-2' } as const;
export const WALLET = { type: 'cash_wallet', id: 'wallet-1' } as const;

/**
 * The card user, with a debit card on the same account, a second account at the same bank and a cash
 * wallet: every source starts at zero.
 */
export function openLedger() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO card (id, user_id, product_id, kind, name, created_at)
      VALUES ('debit-1', '${USER_ID}', 'product-1', 'debit', 'Debit', 2);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-2', '${USER_ID}', 'bank-1', 'Savings', 2);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
      VALUES ('product-2', '${USER_ID}', 'account-2', 'savings', 'Savings', 'COP', 2);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1);
    INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', '${USER_ID}', 'Salary', 'income', 1);
  `);
  let next = 0;
  /** One movement on a source, in cents. */
  const movement = (
    column: 'product_id' | 'cash_wallet_id' | 'card_id',
    sourceId: string,
    type: 'income' | 'expense',
    cents: number,
    { at = 1000, currency = 'COP', primary = null as number | null } = {},
  ) => {
    const id = `movement-${(next += 1)}`;
    sqlite
      .prepare(
        `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents, ${column}, category_id, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(id, USER_ID, type, cents, currency, primary, sourceId, type === 'income' ? 'category-2' : 'category-1', at);
    return id;
  };
  const closedAt = (table: 'product' | 'card' | 'cash_wallet', id: string) =>
    sqlite.prepare(`SELECT closed_at AS at FROM ${table} WHERE id = ?`).get(id)?.at ?? null;
  const count = (table: string) => Number(sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get()!.n);
  return { sqlite, d1, db: createDb(d1), movement, closedAt, count };
}

/** The code a call failed with, the way HTTP and MCP render it; null when it went through. */
export async function codeOf(call: Promise<unknown>): Promise<string | null> {
  try {
    await call;
    return null;
  } catch (error) {
    const known = asAppError(error);
    if (!known) throw error;
    return known.code;
  }
}

/** Runs `meanwhile` right before the next batch reaches the database, as another request would. */
export function beforeNextBatch(d1: D1Database, meanwhile: () => void) {
  const batch = d1.batch.bind(d1);
  d1.batch = (async (statements: D1PreparedStatement[]) => {
    d1.batch = batch;
    meanwhile();
    return batch(statements);
  }) as typeof d1.batch;
}
