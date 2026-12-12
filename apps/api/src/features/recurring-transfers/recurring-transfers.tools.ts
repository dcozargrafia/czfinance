import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import type { McpContext } from '../../shared/mcp-context'
import { createRecurringTransfer, createRecurringTransferInput } from './create-recurring-transfer'
import { deleteRecurringTransfer } from './delete-recurring-transfer'
import { listRecurringTransfers } from './list-recurring-transfers'

export const recurringTransferTools = [
  toolDefinition({
    name: 'list_recurring_transfers',
    description:
      'Recurring transfers: money the user moves between two of their own accounts on a schedule. Nothing is recorded yet; each due date waits for the user to confirm it.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => ({
    recurringTransfers: await listRecurringTransfers(ctx.context.db, ctx.context.userId),
  })),

  toolDefinition({
    name: 'create_recurring_transfer',
    description:
      "Move money between two of the user's own sources on a schedule (for example into savings every month). The origin and the destination are a product or a cash wallet, never a card, and both have to hold the transfer's currency. It records nothing now.",
    inputSchema: createRecurringTransferInput,
  }).server<McpContext>((input, ctx) => createRecurringTransfer(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'delete_recurring_transfer',
    description: 'Stop a recurring transfer. The transfers it already produced stay in the history.',
    inputSchema: z.object({ id: z.string().min(1) }),
  }).server<McpContext>((input, ctx) => deleteRecurringTransfer(ctx.context.db, ctx.context.userId, input.id)),
] as const
