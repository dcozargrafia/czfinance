import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { httpPushEffects } from '../push/send-push';
import { adjustBalance, adjustBalanceInput } from './adjust-balance';
import { correctOpening, correctOpeningInput, previewOpening, previewOpeningInput } from './correct-opening';
import { listBalanceAdjustmentsInput, listSourceAdjustments } from './list-balance-adjustments';

export const balanceAdjustmentsRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', queryParams(listBalanceAdjustmentsInput), async (c) =>
    c.json(await listSourceAdjustments(c.var.db, c.var.userId, c.req.valid('query'))),
  )
  .post('/', jsonBody(adjustBalanceInput), async (c) =>
    c.json(await adjustBalance(c.var.db, c.var.userId, c.req.valid('json'), httpPushEffects(c)), 201),
  )
  .get('/:id/correction', queryParams(previewOpeningInput), async (c) =>
    c.json(await previewOpening(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('query').observedBalance)),
  )
  .patch('/:id', jsonBody(correctOpeningInput), async (c) =>
    c.json(await correctOpening(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  );
