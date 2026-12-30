import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';

/** The name of the figure: what is left of a budget, or how far over it the month is. */
export const budgetLeftLabel = (left: number) => (left < 0 ? m.budgets_over() : m.budgets_left());

/** The same in one piece: "Te quedan 87,60 €", "Excedido por 34,00 €". */
export const budgetLeftText = (left: number, currency: string) =>
  left < 0
    ? `${budgetLeftLabel(left)} ${formatMoney(-left, currency)}`
    : m.overview_watch_left({ amount: formatMoney(left, currency) });
