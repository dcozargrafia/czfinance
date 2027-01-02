import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { deleteBudget } from './delete-budget';
import { listBudgets } from './list-budgets';
import { setBudget, setBudgetInput } from './set-budget';

export const budgetTools = [
  toolDefinition({
    name: 'list_budgets',
    description:
      "List the user's category budgets with what each one has spent this month less its refunds, and what is left of it. `limit` is the amount of the budget.",
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => ({ budgets: await listBudgets(ctx.context.db, ctx.context.userId) })),

  toolDefinition({
    name: 'set_budget',
    description:
      'Set the budget of a category: what it may spend in a month. One budget per category; a new amount replaces the old one and keeps its currency unless you pass another.',
    inputSchema: setBudgetInput,
  }).server<McpContext>((input, ctx) => setBudget(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'delete_budget',
    description: 'Remove the budget of a category. The movements it counted stay. Confirm with the user first.',
    inputSchema: z.object({ id: z.string().min(1) }),
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteBudget(ctx.context.db, ctx.context.userId, input.id)),
] as const;
