import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { cents, createdAt, id, timestamp } from '../../shared/schema-columns';
import {
  CARD_BRANDS,
  CARD_COLORS,
  CARD_KINDS,
  INTEREST_RATE_PERIODS,
  PRODUCT_TYPES,
  YIELD_PAYOUTS,
} from './account-constants';

export { CARD_BRANDS, CARD_COLORS, CARD_KINDS, INTEREST_RATE_PERIODS, PRODUCT_TYPES, YIELD_PAYOUTS };

export const bank = sqliteTable(
  'bank',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('bank_user_created_idx').on(table.userId, table.createdAt)],
);

export const bankAccount = sqliteTable(
  'bank_account',
  {
    id: id(),
    userId: ownerId(),
    bankId: text('bank_id')
      .notNull()
      .references(() => bank.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    last4: text('last4'),
    createdAt: createdAt(),
  },
  (table) => [
    index('bank_account_bank_idx').on(table.bankId),
    index('bank_account_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const product = sqliteTable(
  'product',
  {
    id: id(),
    userId: ownerId(),
    bankAccountId: text('bank_account_id')
      .notNull()
      .references(() => bankAccount.id, { onDelete: 'restrict' }),
    type: text('type', { enum: PRODUCT_TYPES }).notNull(),
    name: text('name').notNull(),
    currency: text('currency').notNull(),
    // Effective annual rate (E.A.) in basis points. Feeds an estimate only: it never changes a balance.
    annualRateBps: integer('annual_rate_bps'),
    // A pocket sets money aside inside this product: same bank account, same currency, one level.
    parentProductId: text('parent_product_id').references((): AnySQLiteColumn => product.id, { onDelete: 'restrict' }),
    // How often the interest is paid; the rate is the same either way.
    yieldPayout: text('yield_payout', { enum: YIELD_PAYOUTS }),
    // When the user closed it; null while it is open. Closed with money or debt never happens (design D17).
    closedAt: timestamp('closed_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('product_bank_account_idx').on(table.bankAccountId),
    index('product_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const cashWallet = sqliteTable(
  'cash_wallet',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    currency: text('currency').notNull(),
    closedAt: timestamp('closed_at'),
    createdAt: createdAt(),
  },
  (table) => [index('cash_wallet_user_created_idx').on(table.userId, table.createdAt)],
);

export const card = sqliteTable(
  'card',
  {
    id: id(),
    userId: ownerId(),
    // Debit cards spend from this product; credit cards use its currency for their limit and primary debt.
    productId: text('product_id')
      .notNull()
      .references(() => product.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: CARD_KINDS }).notNull(),
    name: text('name').notNull(),
    last4: text('last4'),
    creditLimitCents: cents('credit_limit_cents'),
    statementDay: integer('statement_day'),
    dueDay: integer('due_day'),
    brand: text('brand', { enum: CARD_BRANDS }),
    // The rate the issuer charges, with the period it is stated in (MV / EA). Presentation only.
    interestRateBps: integer('interest_rate_bps'),
    interestRatePeriod: text('interest_rate_period', { enum: INTEREST_RATE_PERIODS }),
    color: text('color', { enum: CARD_COLORS }),
    closedAt: timestamp('closed_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('card_product_idx').on(table.productId),
    index('card_user_created_idx').on(table.userId, table.createdAt),
  ],
);
