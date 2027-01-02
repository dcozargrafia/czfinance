import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { mcpPushEffects } from '../push/send-push';
import {
  confirmRecurringExpense,
  confirmRecurringExpenseInput,
  deleteRecurringExpense,
  skipRecurringExpense,
  skipRecurringExpenseInput,
  undoSkipRecurringExpense,
  undoSkipRecurringExpenseInput,
} from './confirm-recurring-expense';
import { createRecurringExpense, createRecurringExpenseInput } from './create-recurring-expense';
import { listRecurringExpenses, listRecurringExpensesInput } from './list-recurring-expenses';
import { updateRecurringExpense, updateRecurringExpenseToolInput } from './update-recurring-expense';

export const recurringExpenseTools = [
  toolDefinition({
    name: 'list_recurring',
    description:
      "Recurring expenses (subscriptions, bills). pending true returns only the due ones ('to confirm' inbox); ask the user before confirming each.",
    inputSchema: listRecurringExpensesInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    recurring: await listRecurringExpenses(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  })),

  toolDefinition({
    name: 'create_recurring',
    description:
      'Track a subscription or bill that repeats. It records nothing now: each due date appears in the inbox to confirm or skip.',
    inputSchema: createRecurringExpenseInput,
  }).server<McpContext>((input, ctx) => createRecurringExpense(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'update_recurring',
    description:
      'Correct a recurring expense: only the given fields change, and past expenses keep their amount and link. A source in another currency needs the amount too.',
    inputSchema: updateRecurringExpenseToolInput,
  }).server<McpContext>(({ id, ...patch }, ctx) =>
    updateRecurringExpense(ctx.context.db, ctx.context.userId, id, patch),
  ),

  toolDefinition({
    name: 'delete_recurring',
    description:
      'Stop tracking a recurring expense. Expenses already confirmed from it stay in the history. Confirm with the user first.',
    inputSchema: z.object({ id: z.string().min(1) }),
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteRecurringExpense(ctx.context.db, ctx.context.userId, input.id)),

  toolDefinition({
    name: 'confirm_recurring',
    description:
      'Record a due recurring expense as a real expense (optionally with the real amount) and move it to its next due date.',
    inputSchema: confirmRecurringExpenseInput,
  }).server<McpContext>((input, ctx) =>
    confirmRecurringExpense(ctx.context.db, ctx.context.userId, input, mcpPushEffects(ctx.context)),
  ),

  toolDefinition({
    name: 'skip_recurring',
    description: 'Skip this occurrence of a recurring expense without recording anything (it was not charged).',
    inputSchema: skipRecurringExpenseInput,
  }).server<McpContext>((input, ctx) => skipRecurringExpense(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'undo_skip_recurring',
    description:
      'Bring back a due date of a recurring expense skipped by mistake. Only the last one, while no later one was confirmed or skipped. To undo a confirmation, delete its expense with delete_transaction.',
    inputSchema: undoSkipRecurringExpenseInput,
  }).server<McpContext>((input, ctx) => undoSkipRecurringExpense(ctx.context.db, ctx.context.userId, input)),
] as const;
