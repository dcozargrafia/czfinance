import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { Hono } from 'hono';
import type { AppEnv } from './app-env';
import { createDb, schema } from './db';
import { accountsRoutes } from './features/accounts/accounts.routes';
import { adminRoutes } from './features/admin/admin.routes';
import { createDbAuthAccess } from './features/admin/auth-access';
import { createAuth } from './features/auth/auth';
import { authConfigRoutes } from './features/auth/auth-config.routes';
import { calendarRoutes } from './features/calendar/calendar.routes';
import { balanceAdjustmentsRoutes } from './features/balance-adjustments/balance-adjustments.routes';
import { balancesRoutes } from './features/balances/balances.routes';
import { bankSyncRoutes } from './features/bank-sync/bank-sync.routes';
import { budgetsRoutes } from './features/budgets/budgets.routes';
import { categoriesRoutes } from './features/categories/categories.routes';
import { counterpartiesRoutes } from './features/counterparties/counterparties.routes';
import { demoRoutes } from './features/demo/demo.routes';
import { guestDataHandoff } from './features/demo/move-guest-data.ts';
import { documentsRoutes } from './features/documents/documents.routes';
import { mcpRoutes } from './features/mcp/mcp.routes';
import { onboardingRoutes } from './features/onboarding/onboarding.routes';
import { pushRoutes } from './features/push/push.routes';
import { recurringExpensesRoutes } from './features/recurring-expenses/recurring-expenses.routes';
import { recurringTransfersRoutes } from './features/recurring-transfers/recurring-transfers.routes';
import { cardStatementsRoutes } from './features/card-statements/card-statements.routes';
import { expectedIncomesRoutes } from './features/expected-incomes/expected-incomes.routes';
import { savingsGoalsRoutes } from './features/savings-goals/savings-goals.routes';
import { settingsRoutes } from './features/settings/settings.routes';
import { spendingRoutes } from './features/spending/spending.routes';
import { transactionsRoutes } from './features/transactions/transactions.routes';
import { transfersRoutes } from './features/transfers/transfers.routes';
import { webhooksRoutes } from './features/webhooks/webhooks.routes';
import { userDataRoutes } from './features/user-data/user-data.routes';
import { onError } from './shared/http';
import { resolveLocale } from './shared/locale';

// Public routes that need no Better Auth bootstrap; DB is wired only when bound so env-less tests work.
const publicRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    if (c.env?.DB) c.set('db', createDb(c.env.DB));
    await next();
  })
  .route('/api/auth-config', authConfigRoutes);

// Routes that require per-request DB, Better Auth, and locale context.
const bootstrappedRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    // Per request, never cached per isolate: Better Auth starts D1 I/O on init, and Workers
    // hang when a request awaits I/O that belongs to another request.
    const db = createDb(c.env.DB);
    c.set('db', db);
    c.set(
      'auth',
      createAuth(
        c.env,
        new URL(c.req.url).origin,
        drizzleAdapter(db, { provider: 'sqlite', schema }),
        guestDataHandoff(db),
        createDbAuthAccess(db, c.env),
      ),
    );
    c.set('locale', resolveLocale(c.req.header('accept-language')));
    c.set('requestId', c.req.header('cf-ray') ?? crypto.randomUUID());
    await next();
  })
  // Better Auth serves sign-in, OAuth 2.1 endpoints, JWKS and the RFC 8414 / RFC 9728 discovery documents.
  .on(['GET', 'POST'], ['/api/auth/*', '/.well-known/*'], (c) => c.var.auth.handler(c.req.raw))
  .route('/api/admin', adminRoutes)
  .route('/api/settings', settingsRoutes)
  .route('/api/onboarding', onboardingRoutes)
  .route('/api/accounts', accountsRoutes)
  .route('/api/balances', balancesRoutes)
  .route('/api/bank-sync', bankSyncRoutes)
  .route('/api/categories', categoriesRoutes)
  .route('/api/counterparties', counterpartiesRoutes)
  .route('/api/transactions', transactionsRoutes)
  .route('/api/transfers', transfersRoutes)
  .route('/api/documents', documentsRoutes)
  .route('/api/balance-adjustments', balanceAdjustmentsRoutes)
  .route('/api/recurring-expenses', recurringExpensesRoutes)
  .route('/api/recurring-transfers', recurringTransfersRoutes)
  .route('/api/calendar', calendarRoutes)
  .route('/api/card-statements', cardStatementsRoutes)
  .route('/api/incomes', expectedIncomesRoutes)
  .route('/api/savings', savingsGoalsRoutes)
  .route('/api/spending', spendingRoutes)
  .route('/api/webhooks', webhooksRoutes)
  .route('/api/budgets', budgetsRoutes)
  .route('/api/push-subscriptions', pushRoutes)
  .route('/api/demo', demoRoutes)
  .route('/api/user-data', userDataRoutes)
  .route('/mcp', mcpRoutes);

const app = new Hono<AppEnv>().route('/', publicRoutes).route('/', bootstrappedRoutes).onError(onError);

export { createDb } from './db';
export { runScheduled } from './features/scheduled/run-scheduled';
export { pushConfigFrom } from './features/push/push-config';

export type AppType = typeof app;

export default app;
