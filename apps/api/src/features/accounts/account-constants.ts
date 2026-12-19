import { PALETTE_COLORS } from '../../shared/appearance.ts';

export const PRODUCT_TYPES = ['savings', 'checking', 'payroll', 'investment', 'other', 'pocket'] as const;
/** How often a product's interest is paid. */
export const YIELD_PAYOUTS = ['daily', 'monthly'] as const;
export const CARD_KINDS = ['debit', 'credit'] as const;
export const CARD_BRANDS = ['visa', 'mastercard', 'amex', 'diners', 'other'] as const;
/** How a card states its interest: `monthly` (MV) or `annual` (EA). */
export const INTEREST_RATE_PERIODS = ['monthly', 'annual'] as const;
/** Presentation only: the UI maps a name to a token. */
export const CARD_COLORS = PALETTE_COLORS;
