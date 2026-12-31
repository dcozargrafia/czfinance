import * as m from '@dqfinance/i18n/messages';
import type { Locale } from './locale';

export const ERROR_CODES = [
  'unauthorized',
  'invalid_input',
  'not_found',
  'internal',
  'onboarding_required',
  'already_onboarded',
  'primary_currency_required',
  'currency_not_enabled',
  'source_not_found',
  'source_closed',
  'source_not_closable',
  'source_not_deletable',
  'source_changed',
  'source_parent_closed',
  'bank_not_found',
  'bank_account_not_found',
  'product_not_found',
  'product_currency_locked',
  'card_not_found',
  'category_not_found',
  'category_kind_mismatch',
  'category_system',
  'category_has_transactions',
  'category_in_use',
  'category_merge_same',
  'primary_amount_required',
  'credit_card_required',
  'same_source',
  'received_amount_required',
  'amount_required',
  'transfer_not_found',
  'transfer_already_received',
  'transfer_not_converted',
  'transfer_conversion_amount_mismatch',
  'transfer_conversion_currency_mismatch',
  'transfer_conversion_types_mismatch',
  'transfer_conversion_card_origin',
  'transfer_not_from_inbox',
  'transfer_from_inbox_use_undo',
  'recurring_not_found',
  'recurring_inactive',
  'recurring_conversion_history_too_long',
  'recurring_conversion_history_changed',
  'recurring_transfer_card_origin',
  'recurring_transfer_not_found',
  'expected_income_not_found',
  'expected_income_settled',
  'expected_income_not_undoable',
  'webhook_not_found',
  'webhook_limit',
  'guest_not_allowed',
  'recurring_already_confirmed',
  'recurring_skip_not_undoable',
  'recurring_date_settled',
  'recurring_changed',
  'bill_changed',
  'bill_paid_twice',
  'bill_earlier_due',
  'transfer_match_changed',
  'transfer_match_twice',
  'recurring_transfer_already_confirmed',
  'balance_changed',
  'adjustment_not_found',
  'adjustment_not_opening',
  'budget_not_found',
  'push_not_configured',
  'push_subscription_owned',
  'document_not_found',
  'document_type_not_allowed',
  'document_too_large',
  'guest_document_limit',
  'pocket_parent_required',
  'pocket_type_required',
  'pocket_parent_invalid',
  'pocket_currency_mismatch',
  'pocket_type_locked',
  'card_on_pocket',
  'transaction_not_found',
  'transaction_from_transfer',
  'transaction_installment_not_convertible',
  'transaction_recurring_not_convertible',
  'transaction_card_charge_not_convertible',
  'statement_dates_required',
  'forbidden',
  'invite_not_found',
  'demo_disabled',
  'bank_sync_not_configured',
  'bank_key_invalid',
  'bank_credentials_missing',
  'bank_provider_error',
  'bank_psu_headers_required',
  'bank_rate_limited',
  'bank_connection_not_found',
  'bank_account_link_not_found',
  'bank_product_currency_mismatch',
  'bank_sync_row_not_found',
  'bank_sync_row_unmapped',
  'bank_sync_row_duplicate',
  'bank_pair_not_suggested',
  'bank_sync_row_transfer_mismatch',
  'last_super_admin',
  'wrong_password',
  'email_confirmation_mismatch',
  'rate_limited',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** A failure the caller can act on. Its code is stable; transport layers translate the message. */
export class AppError extends Error {
  // Written out instead of constructor parameter properties: those are not erasable syntax, and a
  // test that imports this module under Node's strip-only TypeScript loader would die on them.
  readonly code: ErrorCode;
  readonly status: number;
  readonly issues?: unknown;

  constructor(code: ErrorCode, status = 400, issues?: unknown) {
    super(code);
    this.code = code;
    this.status = status;
    this.issues = issues;
  }
}

/**
 * What failed as the error a caller can act on, or undefined when it is not one. A batch that writes on
 * a closed account fails inside SQLite (accounts/open-guard.ts), so its code comes in the message, and so
 * does the one of a transfer that changed since the user picked it (transfers/transfer-legs.ts).
 */
export function asAppError(error: unknown): AppError | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof AppError) return current;
    if (/JSON path[^\n]*source_closed/i.test(current.message)) return new AppError('source_closed', 409);
    if (/JSON path[^\n]*transfer_match_changed/i.test(current.message))
      return new AppError('transfer_match_changed', 409);
  }
  return undefined;
}

/** Whether something on the way down failed with that message: drizzle wraps the database's own error. */
export function failedWith(error: unknown, message: RegExp): boolean {
  for (let current = error; current instanceof Error; current = current.cause)
    if (message.test(current.message)) return true;
  return false;
}

export const errorMessage = (code: ErrorCode, locale: Locale) => m[`error_${code}`]({}, { locale });

/** Throws AppError(code, 404) when a row lookup came back empty. */
export function found<T>(row: T | undefined, code: ErrorCode): T {
  if (row === undefined) throw new AppError(code, 404);
  return row;
}
