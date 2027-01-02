import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import {
  arriveExpectedIncome,
  arriveExpectedIncomeToolInput,
  reopenExpectedIncome,
  reopenExpectedIncomeToolInput,
  skipExpectedIncome,
  skipExpectedIncomeToolInput,
} from './answer-expected-income';
import { createExpectedIncome, createExpectedIncomeInput } from './create-expected-income';
import { deleteExpectedIncome } from './delete-expected-income';
import { listExpectedIncomes } from './list-expected-incomes';
import { updateExpectedIncome, updateExpectedIncomeToolInput } from './update-expected-income';

export const expectedIncomeTools = [
  toolDefinition({
    name: 'list_expected_incomes',
    description:
      'List the incomes the user expects, with the first date of each that waits (`nextOn`). Before today it is late: the forecast does not count it, so ask the user whether it arrived or is not coming. The forecast counts on the dates from today on.',
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => ({
    incomes: await listExpectedIncomes(ctx.context.db, ctx.context.userId),
  })),

  toolDefinition({
    name: 'create_expected_income',
    description:
      'Add an income the user expects: what it is, how much it brings and how often it arrives. The currency defaults to the primary one.',
    inputSchema: createExpectedIncomeInput,
  }).server<McpContext>((input, ctx) => createExpectedIncome(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'update_expected_income',
    description: 'Correct an expected income: only the given fields change. Its currency stays.',
    inputSchema: updateExpectedIncomeToolInput,
  }).server<McpContext>(({ id, ...patch }, ctx) => updateExpectedIncome(ctx.context.db, ctx.context.userId, id, patch)),

  toolDefinition({
    name: 'confirm_expected_income',
    description:
      'Say that an income already recorded is one the user expected, so the forecast stops counting that date. A clear one is linked on its own when it is recorded (`settledIncome` in create_transaction, `settledIncomes` in import_transactions). When it is not recorded yet, use create_transaction with expectedIncome instead.',
    inputSchema: arriveExpectedIncomeToolInput,
  }).server<McpContext>(({ id, ...input }, ctx) => arriveExpectedIncome(ctx.context.db, ctx.context.userId, id, input)),

  toolDefinition({
    name: 'skip_expected_income',
    description:
      'Say that the income of the first date that waits is not coming. The later ones stay. Ask the user first.',
    inputSchema: skipExpectedIncomeToolInput,
  }).server<McpContext>(({ id, ...input }, ctx) => skipExpectedIncome(ctx.context.db, ctx.context.userId, id, input)),

  toolDefinition({
    name: 'undo_expected_income_answer',
    description:
      'Ask about the last date answered again: takes back a skip (`undoableSkip`), or unlinks an income that was not the expected one (`lastArrival`). The income stays recorded; delete_transaction removes it and reopens the date too.',
    inputSchema: reopenExpectedIncomeToolInput,
  }).server<McpContext>(({ id, ...input }, ctx) => reopenExpectedIncome(ctx.context.db, ctx.context.userId, id, input)),

  toolDefinition({
    name: 'delete_expected_income',
    description: 'Delete an expected income. The movements it produced stay. Confirm with the user first.',
    inputSchema: z.object({ id: z.string().min(1) }),
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteExpectedIncome(ctx.context.db, ctx.context.userId, input.id)),
] as const;
