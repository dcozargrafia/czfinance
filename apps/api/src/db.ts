import { drizzle } from 'drizzle-orm/d1';
import * as accountSchema from './features/accounts/account.schema';
import * as adminSchema from './features/admin/admin.schema';
import * as authSchema from './features/auth/auth.schema';
import * as balanceAdjustmentSchema from './features/balance-adjustments/balance-adjustment.schema';
import * as bankSyncSchema from './features/bank-sync/bank-credential.schema';
import * as bankConnectionSchema from './features/bank-sync/bank-connection.schema';
import * as bankAccountLinkSchema from './features/bank-sync/bank-account-link.schema';
import * as bankSyncRowSchema from './features/bank-sync/bank-sync-row.schema';
import * as budgetSchema from './features/budgets/budget.schema';
import * as cardPaymentNoticeSchema from './features/webhooks/card-payment-notice.schema';
import * as cardStatementSchema from './features/card-statements/card-statement.schema';
import * as categorySchema from './features/categories/category.schema';
import * as documentsSchema from './features/documents/document.schema';
import * as expectedIncomeSchema from './features/expected-incomes/expected-income.schema';
import * as pushSubscriptionSchema from './features/push/push-subscription.schema';
import * as recurringExpenseSchema from './features/recurring-expenses/recurring-expense.schema';
import * as subscriptionDismissalSchema from './features/recurring-expenses/subscription-dismissal.schema';
import * as recurringTransferSchema from './features/recurring-transfers/recurring-transfer.schema';
import * as savingsGoalSchema from './features/savings-goals/savings-goal.schema';
import * as settingsSchema from './features/settings/settings.schema';
import * as transactionSchema from './features/transactions/transaction.schema';
import * as transferSchema from './features/transfers/transfer.schema';
import * as webhookSchema from './features/webhooks/webhook.schema';

// Composition root for the database: every feature's *.schema.ts is registered here.
export const schema = {
  ...authSchema,
  ...adminSchema,
  ...settingsSchema,
  ...accountSchema,
  ...cardStatementSchema,
  ...cardPaymentNoticeSchema,
  ...categorySchema,
  ...transactionSchema,
  ...transferSchema,
  ...balanceAdjustmentSchema,
  ...bankSyncSchema,
  ...bankConnectionSchema,
  ...bankAccountLinkSchema,
  ...bankSyncRowSchema,
  ...recurringExpenseSchema,
  ...subscriptionDismissalSchema,
  ...recurringTransferSchema,
  ...pushSubscriptionSchema,
  ...documentsSchema,
  ...savingsGoalSchema,
  ...expectedIncomeSchema,
  ...webhookSchema,
  ...budgetSchema,
};

export const createDb = (d1: D1Database) => drizzle(d1, { schema });

export type Db = ReturnType<typeof createDb>;
