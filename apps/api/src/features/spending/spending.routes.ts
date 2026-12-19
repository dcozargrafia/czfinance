import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { getCategorySpending, getCategorySpendingInput } from './get-category-spending';
import { getForecast } from './get-forecast';
import { getSafeToSpend } from './get-safe-to-spend';

export const spendingRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/safe-to-spend', async (c) => c.json(await getSafeToSpend(c.var.db, c.var.userId)))
  .get('/forecast', async (c) => c.json(await getForecast(c.var.db, c.var.userId)))
  .get('/by-category', queryParams(getCategorySpendingInput), async (c) =>
    c.json(await getCategorySpending(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  );
