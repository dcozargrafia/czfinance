import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { getCategorySpending, getCategorySpendingInput } from './get-category-spending';
import { getForecast } from './get-forecast';
import { getSafeToSpend } from './get-safe-to-spend';

export const spendingTools = [
  toolDefinition({
    name: 'safe_to_spend',
    description:
      'How much the user may spend today, in their primary currency: what the spendable accounts and wallets hold, plus the income expected before the next payday and the months of a spread expense still to come, minus the bills and the credit card statements still due, what the yearly bills and the savings goals not yet reached should already hold, divided by the days until that payday (or the end of the month). The money in a savings or investment product is set aside, so it is never part of this number; setAside says how much is. The cap the user set for the month holds it down when it is lower.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => getSafeToSpend(ctx.context.db, ctx.context.userId)),

  toolDefinition({
    name: 'forecast',
    description:
      "The projected balance of each day until the end of the month, and the day it is lowest: what the accounts and wallets hold now, plus the bills and card statements that fall due and the incomes the user expects, minus this month's average daily spending from tomorrow on.",
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => getForecast(ctx.context.db, ctx.context.userId)),

  toolDefinition({
    name: 'spending_by_category',
    description:
      "What the expenses of one calendar month went to, per currency and category, largest first, with the month before beside every figure. Only expenses count: transfers and balance adjustments never do. A purchase spread over months weighs that month's share, as in the budgets. Currencies are never converted or added together.",
    inputSchema: getCategorySpendingInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) =>
    getCategorySpending(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  ),
] as const;
