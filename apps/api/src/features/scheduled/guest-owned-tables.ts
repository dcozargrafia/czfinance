import { bank, bankAccount, card, cashWallet, product } from '../accounts/account.schema.ts'
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema.ts'
import { budget } from '../budgets/budget.schema.ts'
import { cardStatement } from '../card-statements/card-statement.schema.ts'
import { category } from '../categories/category.schema.ts'
import { counterparty } from '../counterparties/counterparty.schema.ts'
import { document } from '../documents/document.schema.ts'
import { expectedIncome } from '../expected-incomes/expected-income.schema.ts'
import { pushSubscription } from '../push/push-subscription.schema.ts'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema.ts'
import { savingsContribution, savingsGoal } from '../savings-goals/savings-goal.schema.ts'
import { userCurrency, userSettings } from '../settings/settings.schema.ts'
import { transaction } from '../transactions/transaction.schema.ts'
import { transfer } from '../transfers/transfer.schema.ts'
import { webhook } from '../webhooks/webhook.schema.ts'

/**
 * Every table a user owns, parents before children.
 *
 * The scheduled run deletes the abandoned guests and then deletes these in reverse, so a `restrict`
 * foreign key never stops the batch. A table left out here keeps its rows, and the user row cannot go.
 */
export const guestOwnedTables = [
  userSettings,
  userCurrency,
  category,
  bank,
  bankAccount,
  product,
  cashWallet,
  card,
  cardStatement,
  counterparty,
  transaction,
  recurringExpense,
  balanceAdjustment,
  transfer,
  document,
  pushSubscription,
  savingsGoal,
  savingsContribution,
  expectedIncome,
  webhook,
  budget,
]
