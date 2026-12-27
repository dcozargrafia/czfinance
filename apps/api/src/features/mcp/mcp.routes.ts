// `with` is what Node needs to load it in the tests, and Node only gives a JSON file a default export.
import packageJson from '../../../package.json' with { type: 'json' };
import { requireMcpAuth } from '@better-auth/mcp';
import { createMCPServer } from '@tanstack/ai-mcp/server';
import { Hono } from 'hono';
import * as m from '@dqfinance/i18n/messages';
import type { AppEnv } from '../../app-env';
import { MCP_SCOPES, mcpResource } from '../auth/auth';
import { accountTools } from '../accounts/accounts.tools';
import { balanceAdjustmentTools } from '../balance-adjustments/balance-adjustments.tools';
import { balanceTools } from '../balances/balances.tools';
import { budgetTools } from '../budgets/budgets.tools';
import { calendarTools } from '../calendar/calendar.tools';
import { cardStatementTools } from '../card-statements/card-statements.tools';
import { categoryTools } from '../categories/categories.tools';
import { documentTools } from '../documents/documents.tools';
import { recurringExpenseTools } from '../recurring-expenses/recurring-expenses.tools';
import { recurringTransferTools } from '../recurring-transfers/recurring-transfers.tools';
import { pushConfigFrom } from '../push/push-config';
import { getWaitUntil } from '../push/send-push';
import { expectedIncomeTools } from '../expected-incomes/expected-incomes.tools';
import { savingsGoalTools } from '../savings-goals/savings-goals.tools';
import { settingTools } from '../settings/settings.tools';
import { spendingTools } from '../spending/spending.tools';
import { transactionTools } from '../transactions/transactions.tools';
import { webhookTools } from '../webhooks/webhooks.tools';
import { transferTools } from '../transfers/transfers.tools';
import { getMcpLocale } from './guest-access';
import { wrapMcpTools } from './tool-handler';

// Each feature contributes its tools here.
export const mcpTools = [
  ...settingTools,
  ...accountTools,
  ...balanceTools,
  ...categoryTools,
  ...transactionTools,
  ...transferTools,
  ...balanceAdjustmentTools,
  ...recurringExpenseTools,
  ...recurringTransferTools,
  ...documentTools,
  ...calendarTools,
  ...cardStatementTools,
  ...expectedIncomeTools,
  ...savingsGoalTools,
  ...spendingTools,
  ...webhookTools,
  ...budgetTools,
];

const mcpServer = createMCPServer({ name: 'czfinance', version: packageJson.version, tools: wrapMcpTools(mcpTools) });

export const mcpRoutes = new Hono<AppEnv>().all('/', (c) =>
  requireMcpAuth(
    c.var.auth,
    async (request, claims) => {
      if (!claims.sub) return Response.json({ error: 'invalid_token' }, { status: 401 });
      // A guest may not reach the tools: it explores the app, it does not hand it to an agent.
      const locale = await getMcpLocale(c.var.db, claims.sub);
      if (locale === null) {
        return Response.json({ error: 'forbidden', error_description: m.guest_mcp_denied() }, { status: 403 });
      }
      // Pass only the bindings tools need, not the env that holds auth secrets.
      const push = pushConfigFrom(c.env);
      const waitUntil = getWaitUntil(c);
      return mcpServer.handle(request, {
        context: { db: c.var.db, userId: claims.sub, locale, push, waitUntil, documents: c.env.DOCUMENTS },
      });
    },
    {
      resource: mcpResource(new URL(c.req.url).origin),
      requiredScopes: MCP_SCOPES,
      // No `jwksUrl`: without one, Better Auth reads the signing keys in-process. With one, it
      // fetches them over HTTP, and a Worker cannot fetch its own hostname ("Jwks failed: <none>").
    },
  )(c.req.raw),
);
