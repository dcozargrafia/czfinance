import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { getCategorySpending, getCategorySpendingInput } from './get-category-spending';
import { getForecast } from './get-forecast';
import { getSpendingHistory, getSpendingHistoryInput } from './get-spending-history';

export const spendingRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/forecast', async (c) => c.json(await getForecast(c.var.db, c.var.userId)))
  .get('/by-category', queryParams(getCategorySpendingInput), async (c) =>
    c.json(await getCategorySpending(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  )
  .get('/history', queryParams(getSpendingHistoryInput), async (c) =>
    c.json(await getSpendingHistory(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  );
