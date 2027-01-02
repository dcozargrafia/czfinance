import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { mcpPushEffects } from '../push/send-push';
import {
  confirmRecurringTransfer,
  confirmRecurringTransferInput,
  skipRecurringTransfer,
  skipRecurringTransferInput,
  undoSkipRecurringTransfer,
  undoSkipRecurringTransferInput,
} from './confirm-recurring-transfer';
import { convertRecurringExpense, convertRecurringExpenseInput } from './convert-recurring-expense';
import { createRecurringTransfer, createRecurringTransferInput } from './create-recurring-transfer';
import { deleteRecurringTransfer } from './delete-recurring-transfer';
import { listRecurringTransfers } from './list-recurring-transfers';
import { updateRecurringTransfer, updateRecurringTransferToolInput } from './update-recurring-transfer';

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
    name: 'update_recurring_transfer',
    description:
      'Correct a recurring transfer: only the given fields change, and past transfers stay as they were. Both sides hold one currency, and a new one needs the amount too.',
    inputSchema: updateRecurringTransferToolInput,
  }).server<McpContext>(({ id, ...patch }, ctx) =>
    updateRecurringTransfer(ctx.context.db, ctx.context.userId, id, patch),
  ),

  toolDefinition({
    name: 'confirm_recurring_transfer',
    description:
      "Book a due recurring transfer between the user's two accounts, optionally with a different amount for this one occurrence, and move it to its next due date. The definition keeps its own amount.",
    inputSchema: confirmRecurringTransferInput,
  }).server<McpContext>((input, ctx) =>
    confirmRecurringTransfer(ctx.context.db, ctx.context.userId, input, mcpPushEffects(ctx.context)),
  ),

  toolDefinition({
    name: 'skip_recurring_transfer',
    description:
      'Skip this due date of a recurring transfer without moving any money, and move it to its next due date.',
    inputSchema: skipRecurringTransferInput,
  }).server<McpContext>((input, ctx) => skipRecurringTransfer(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'undo_skip_recurring_transfer',
    description:
      'Bring back a due date of a recurring transfer skipped by mistake. Only the last one, while no later one was confirmed or skipped. To undo a confirmation, delete its transfer with delete_transfer.',
    inputSchema: undoSkipRecurringTransferInput,
  }).server<McpContext>((input, ctx) => undoSkipRecurringTransfer(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'delete_recurring_transfer',
    description:
      'Stop a recurring transfer. The transfers it already produced stay in the history. Confirm with the user first.',
    inputSchema: z.object({ id: z.string().min(1) }),
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteRecurringTransfer(ctx.context.db, ctx.context.userId, input.id)),

  toolDefinition({
    name: 'convert_recurring_expense',
    description:
      "Turn a whole recurring expense into a recurring transfer between two of the user's own accounts, keeping its schedule. The recurring expense stops. `history` decides what its past movements become: 'keep' leaves them as expenses and unlinks them, 'convert' rewrites each one into the transfer it should have been, all of them or none, and every one stays undoable. Confirm with the user first. `preview: true` answers how many movements that would rewrite and their total, writing nothing.",
    inputSchema: convertRecurringExpenseInput,
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => convertRecurringExpense(ctx.context.db, ctx.context.userId, input)),
] as const;
