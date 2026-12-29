import * as m from '@dqfinance/i18n/messages';
import type { Locale } from '../../shared/locale';
import { formatMoney } from '../../shared/money.ts';
import { previousMonthOf } from '../spending/category-spending.ts';

/** What a push announces. The web refetches its queries on any push, so the copy only says what changed. */
export type PushKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'transfer_received'
  | 'balance_adjustment'
  | 'import'
  | 'bank_consent_expiring'
  | 'bill_due'
  | 'recurring_transfer_due';

/** A budget whose category crossed 80% (close) or 100% (over) of its month; `category` is its display name. */
export type BudgetAlert = { budget: 'close' | 'over'; category: string; categoryId: string; currency: string };

/**
 * The summary of a month's spending (#60), already worked out; `category` is the highlight's display
 * name and `changePercent` is null when the month before spent nothing.
 */
export type MonthlySummaryPush = {
  summary: {
    month: string;
    currency: string;
    totalCents: number;
    changePercent: number | null;
    highlight: { kind: 'riser' | 'top'; category: string };
  };
};

/** A card payment inside the lead time; `amountCents` is null while its statement is not recorded. */
export type CardPaymentPush = {
  cardPayment: { cardId: string; name: string; dueOn: string; amountCents: number | null; currency: string };
};

/** What a notification shows, and the page a tap on it opens when that is not the app's home. */
export type PushCopy = { title: string; body: string; url?: string };

/** Everything a push can announce. */
export type PushContent = PushKind | BudgetAlert | MonthlySummaryPush | CardPaymentPush;

export function pushCopy(kind: PushContent, locale: Locale): PushCopy {
  if (typeof kind === 'object' && 'cardPayment' in kind) return cardPaymentCopy(kind.cardPayment, locale);
  if (typeof kind === 'object' && 'summary' in kind) return monthlySummaryCopy(kind.summary, locale);
  if (typeof kind === 'object') {
    const params = { category: kind.category };
    const url = `/spending?${new URLSearchParams({ category: kind.categoryId, currency: kind.currency })}`;
    return kind.budget === 'close'
      ? { title: m.push_budget_close_title(params, { locale }), body: m.push_budget_close_body({}, { locale }), url }
      : { title: m.push_budget_over_title(params, { locale }), body: m.push_budget_over_body({}, { locale }), url };
  }
  const title = {
    income: m.push_income_title,
    expense: m.push_expense_title,
    transfer: m.push_transfer_title,
    transfer_received: m.push_transfer_received_title,
    balance_adjustment: m.push_balance_adjustment_title,
    import: m.push_import_title,
    bank_consent_expiring: m.push_bank_consent_expiring_title,
    bill_due: m.push_bill_due_title,
    recurring_transfer_due: m.push_recurring_transfer_due_title,
  }[kind]({}, { locale });
  // Some kinds announce no movement: they say what to do instead of reusing the balances-changed body.
  const body =
    kind === 'bank_consent_expiring'
      ? m.push_bank_consent_expiring_body({}, { locale })
      : kind === 'bill_due'
        ? m.push_bill_due_body({}, { locale })
        : kind === 'recurring_transfer_due'
          ? m.push_recurring_transfer_due_body({}, { locale })
          : m.push_body({}, { locale });
  return { title, body };
}

/** The date and not "soon": the same words stay true for a payment that is already late. */
function cardPaymentCopy(payment: CardPaymentPush['cardPayment'], locale: Locale): PushCopy {
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${payment.dueOn}T00:00:00Z`),
  );
  return {
    title: m.push_card_payment_title({ card: payment.name, date }, { locale }),
    body:
      payment.amountCents === null
        ? m.push_card_payment_missing_body({}, { locale })
        : m.push_card_payment_body({ amount: formatMoney(payment.amountCents, payment.currency, locale) }, { locale }),
    url: `/accounts/card/${payment.cardId}`,
  };
}

const monthName = (month: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

/** "+12 %", "−8 %" (U+2212, as the app writes a negative), "0 %", in the user's language. */
function signedPercent(percent: number, locale: Locale) {
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '';
  return sign + new Intl.NumberFormat(locale, { style: 'percent' }).format(Math.abs(percent) / 100);
}

function monthlySummaryCopy(summary: MonthlySummaryPush['summary'], locale: Locale): PushCopy {
  const month = monthName(summary.month, locale);
  const title = m.push_monthly_summary_title(
    {
      month: month.charAt(0).toLocaleUpperCase(locale) + month.slice(1),
      total: formatMoney(summary.totalCents, summary.currency, locale),
    },
    { locale },
  );
  const change =
    summary.changePercent === null
      ? null
      : m.push_monthly_summary_change(
          {
            change: signedPercent(summary.changePercent, locale),
            previousMonth: monthName(previousMonthOf(summary.month), locale),
          },
          { locale },
        );
  const params = { category: summary.highlight.category };
  const highlight =
    summary.highlight.kind === 'riser'
      ? m.push_monthly_summary_riser(params, { locale })
      : m.push_monthly_summary_top(params, { locale });
  return {
    title,
    body: change ? `${change} ${highlight}` : highlight,
    // No month: the page always ends today, and the month summed up is its last complete one.
    url: '/spending',
  };
}
