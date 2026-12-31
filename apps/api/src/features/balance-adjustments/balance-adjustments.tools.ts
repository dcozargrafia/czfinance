import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { mcpPushEffects } from '../push/send-push';
import { adjustBalance, adjustBalanceInput } from './adjust-balance';
import { listLatestAdjustments } from './list-balance-adjustments';

export const balanceAdjustmentTools = [
  toolDefinition({
    name: 'list_balance_adjustments',
    description:
      'The last 100 balance corrections, newest first: source, balance observed, the difference it makes, and whether it is the opening the past works back from.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => ({
    adjustments: await listLatestAdjustments(ctx.context.db, ctx.context.userId),
  })),

  toolDefinition({
    name: 'adjust_balance',
    description:
      "Set the real balance of a source when the app's balance does not match the bank. The difference is an adjustment, not income or expense. Confirm with the user first.",
    inputSchema: adjustBalanceInput,
  }).server<McpContext>((input, ctx) =>
    adjustBalance(ctx.context.db, ctx.context.userId, input, mcpPushEffects(ctx.context)),
  ),
] as const;
