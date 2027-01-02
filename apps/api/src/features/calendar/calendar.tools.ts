import { toolDefinition } from '@tanstack/ai';
import type { McpContext } from '../../shared/mcp-context';
import { getCalendar, getCalendarInput } from './get-calendar';

export const calendarTools = [
  toolDefinition({
    name: 'get_calendar',
    description:
      "Day by day in the user's timezone, up to 62 days: amounts spent and received per currency, recurring expenses falling due, what each credit card statement still asks for on its payment day (cardPayments; remaining is null while the statement is missing), and the expected incomes that wait (one that is late shows today, with `late` and the day it was expected on). A refund lowers what its day spent, even below zero, and is not received. Transfers and adjustments are not counted; paying a card is a transfer, so never add cardPayments to spending. A purchase in installments counts whole on its day; for what a month spent, use spending_by_category.",
    inputSchema: getCalendarInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>((input, ctx) => getCalendar(ctx.context.db, ctx.context.userId, ctx.context.locale, input)),
] as const;
