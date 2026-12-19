import * as m from '@dqfinance/i18n/messages';
import type { Locale } from '../../shared/locale';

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

/** A budget whose category crossed 80% (close) or 100% (over) of its monthly limit; `category` is its display name. */
export type BudgetAlert = { budget: 'close' | 'over'; category: string };

export function pushCopy(kind: PushKind | BudgetAlert, locale: Locale) {
  if (typeof kind === 'object') {
    const params = { category: kind.category };
    return kind.budget === 'close'
      ? { title: m.push_budget_close_title(params, { locale }), body: m.push_budget_close_body({}, { locale }) }
      : { title: m.push_budget_over_title(params, { locale }), body: m.push_budget_over_body({}, { locale }) };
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
