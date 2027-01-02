import { m } from '#/shared/i18n';

type Movement = { type: 'income' | 'expense'; refund?: boolean };

/**
 * The side a movement counts on, and the kind of its category (design D3): a refund is an income by its
 * type and lowers an expense category.
 */
export const countedSide = ({ type, refund }: Movement) => (refund ? 'expense' : type);

/** What a movement is, read before its amount: the color and the sign alone say less. */
export const movementLabel = ({ type, refund }: Movement) =>
  refund ? m.transactions_refund_badge() : type === 'income' ? m.label_income() : m.label_expense();

/** The color of an amount: green is only for income that counts, so a refund stays in ink with its plus. */
export const amountTone = ({ excluded, ...movement }: Movement & { excluded?: boolean }) =>
  excluded ? 'text-muted-foreground' : countedSide(movement) === 'income' ? 'text-income' : 'text-ink';
