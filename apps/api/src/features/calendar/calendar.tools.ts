import { toolDefinition } from '@tanstack/ai';
import type { McpContext } from '../../shared/mcp-context';
import { getCalendar, getCalendarInput } from './get-calendar';

export const calendarTools = [
  toolDefinition({
    name: 'get_calendar',
    description:
      "Day by day in the user's timezone, up to 62 days: amounts spent and received per currency, and recurring expenses falling due. Transfers and adjustments are not counted. A purchase in installments counts whole on its day; for what a month spent, use spending_by_category.",
    inputSchema: getCalendarInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>((input, ctx) => getCalendar(ctx.context.db, ctx.context.userId, ctx.context.locale, input)),
] as const;
