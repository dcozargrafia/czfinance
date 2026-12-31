import type { InferResponseType } from 'hono/client';
import type { api } from '#/shared/api';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';

type Preview = InferResponseType<(typeof api.api)['balance-adjustments'][':id']['correction']['$get'], 200>;

/** What a correction leaves today, in words: the balance or the debt, and the card's total when it is another figure. */
export function announcement({ currency, cardCurrency, current, corrected }: Preview): string[] {
  const isCard = cardCurrency !== null;
  const amounts = { amount: formatMoney(corrected.balance, currency), current: formatMoney(current.balance, currency) };
  const stays = corrected.balance === current.balance;
  const first = isCard
    ? stays
      ? m.opening_debt_stays(amounts)
      : m.opening_debt_moves(amounts)
    : stays
      ? m.opening_today_stays(amounts)
      : m.opening_today_moves(amounts);
  if (!isCard || corrected.cardTotal === null || current.cardTotal === null) return [first];
  if (currency === cardCurrency && corrected.cardTotal === corrected.balance) return [first];

  const totals = {
    amount: formatMoney(corrected.cardTotal, cardCurrency),
    current: formatMoney(current.cardTotal, cardCurrency),
  };
  return [
    first,
    corrected.cardTotal === current.cardTotal ? m.opening_total_stays(totals) : m.opening_total_moves(totals),
  ];
}
