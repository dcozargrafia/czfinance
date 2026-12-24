import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { getCategorySpending, getCategorySpendingInput } from './get-category-spending';
import { getForecast } from './get-forecast';

export const spendingTools = [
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
