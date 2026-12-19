import { CARD_KINDS, PRODUCT_TYPES } from '@dqfinance/api/constants';
import { m } from '../../shared/i18n.ts';

/** Every product type the API knows; a type the API adds fails the build until it has a label. */
export const productTypeLabels: Record<(typeof PRODUCT_TYPES)[number], () => string> = {
  savings: m.product_savings,
  checking: m.product_checking,
  payroll: m.product_payroll,
  investment: m.product_investment,
  other: m.product_other,
  pocket: m.product_pocket,
};

export const cardKindLabels: Record<(typeof CARD_KINDS)[number], () => string> = {
  debit: m.card_debit,
  credit: m.card_credit,
};

/** Types offered when creating a product. A pocket is created inside its parent, never picked here (design D14). */
export const productTypes = PRODUCT_TYPES.filter((value) => value !== 'pocket').map((value) => ({
  value,
  label: productTypeLabels[value],
}));

export const cardKinds = CARD_KINDS.map((value) => ({ value, label: cardKindLabels[value] }));
