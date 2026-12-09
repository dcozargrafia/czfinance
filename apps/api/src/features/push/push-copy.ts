import * as m from '@dqfinance/i18n/messages'
import type { Locale } from '../../shared/locale'

/** What a push announces. The web refetches its queries on any push, so the copy only says what changed. */
export type PushKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'transfer_received'
  | 'balance_adjustment'
  | 'import'
  | 'bank_consent_expiring'

export function pushCopy(kind: PushKind, locale: Locale) {
  const title = {
    income: m.push_income_title,
    expense: m.push_expense_title,
    transfer: m.push_transfer_title,
    transfer_received: m.push_transfer_received_title,
    balance_adjustment: m.push_balance_adjustment_title,
    import: m.push_import_title,
    bank_consent_expiring: m.push_bank_consent_expiring_title,
  }[kind]({}, { locale })
  // A consent reminder is the only kind that announces no movement: it says what to do about it.
  const body =
    kind === 'bank_consent_expiring' ? m.push_bank_consent_expiring_body({}, { locale }) : m.push_body({}, { locale })
  return { title, body }
}
