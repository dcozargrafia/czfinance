import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { getCategorySpending, getCategorySpendingInput } from './get-category-spending';
import { getForecast } from './get-forecast';
import { getSpendingHistory, getSpendingHistoryInput } from './get-spending-history';

export const spendingTools = [
  toolDefinition({
    name: 'forecast',
    description:
      'The projected balance of today and each of the next 30 days (`day` to `periodEnd`), and the day it is lowest: what the accounts and wallets hold now, plus the movements already recorded with a date ahead, the bills and card statements that fall due and the incomes the user expects, minus `dailyPace` from tomorrow on: a seventh of the median of the last 8 complete weeks of everyday spending from accounts, wallets and debit cards. Recurring expenses and credit card purchases are not in it, and refunds do not lower it. `dailyPace` is null with fewer than 3 weeks of expenses, and nothing is subtracted for it. `uncountedCardPayments` are the card payments in those days that nobody can put an amount on, so the balance leaves them out: tell the user. With `statement: missing` the user can record it (record_card_statement); with `open` its cut has not come yet, so there is nothing to record. `lateIncomes` were expected before today and nobody said whether they came: the balance leaves them out too, so tell the user.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => getForecast(ctx.context.db, ctx.context.userId)),

  toolDefinition({
    name: 'spending_by_category',
    description:
      "What the expenses of one calendar month went to, per currency and category, largest first, with the month before beside every figure. Only expenses count, less the refunds of the month, so a figure can be negative: transfers and balance adjustments never do. A purchase spread over months weighs that month's share, as in the budgets. Currencies are never converted or added together.",
    inputSchema: getCategorySpendingInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) =>
    getCategorySpending(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  ),

  toolDefinition({
    name: 'spending_history',
    description:
      "Whether the user spends more than usual: per currency and category, the current month so far (`amount`, unfinished), the `average` of the complete months before it, and each of those months (`earlierAmounts`, in the order of `earlierMonths`, newest first). A month that spent nothing counts as zero in the average; months before the user's first expense are left out, and `average` is null with no complete month. Only expenses count, less the refunds in the month they arrive, and a purchase spread over months weighs each month's share. Currencies are never converted or added together. For one past month use spending_by_category.",
    inputSchema: getSpendingHistoryInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) =>
    getSpendingHistory(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  ),
] as const;
