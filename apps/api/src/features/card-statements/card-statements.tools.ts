import { toolDefinition } from '@tanstack/ai';
import { z } from 'zod';
import type { McpContext } from '../../shared/mcp-context';
import { getCardCycles } from './get-card-cycles';
import { recordCardStatement, recordCardStatementInput } from './record-card-statement';

export const cardStatementTools = [
  toolDefinition({
    name: 'list_card_cycles',
    description:
      "Where each credit card stands in its cycle, in the card's currency: its last cut and payment day, what was charged since that cut, and the latest statement the user recorded with what is paid and what remains. statementMissing is true when the statement of the last cut is not recorded yet; the statement shown is then an earlier one, or null. payments lists what the card still waits for, by payment day; its remaining is null while that statement is missing.",
    inputSchema: z.object({}),
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (_input, ctx) => getCardCycles(ctx.context.db, ctx.context.userId)),

  toolDefinition({
    name: 'record_card_statement',
    description:
      "Record what a credit card's statement asks the user to pay after a cut; recording the same cut again replaces it.",
    inputSchema: recordCardStatementInput,
  }).server<McpContext>((input, ctx) => recordCardStatement(ctx.context.db, ctx.context.userId, input)),
] as const;
