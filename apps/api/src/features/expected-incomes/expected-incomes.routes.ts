import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { z } from 'zod';
import { isoDate } from '../../shared/dates';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import {
  arriveExpectedIncome,
  arriveExpectedIncomeInput,
  listArrivalCandidates,
  reopenExpectedIncome,
  reopenExpectedIncomeInput,
  skipExpectedIncome,
  skipExpectedIncomeInput,
} from './answer-expected-income';
import { createExpectedIncome, createExpectedIncomeInput } from './create-expected-income';
import { deleteExpectedIncome } from './delete-expected-income';
import { listExpectedIncomes } from './list-expected-incomes';
import { updateExpectedIncome, updateExpectedIncomeInput } from './update-expected-income';

export const expectedIncomesRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', async (c) => c.json(await listExpectedIncomes(c.var.db, c.var.userId)))
  .post('/', jsonBody(createExpectedIncomeInput), async (c) =>
    c.json(await createExpectedIncome(c.var.db, c.var.userId, c.req.valid('json')), 201),
  )
  .patch('/:id', jsonBody(updateExpectedIncomeInput), async (c) =>
    c.json(await updateExpectedIncome(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .get('/:id/candidates', queryParams(z.object({ dueOn: isoDate.optional() })), async (c) =>
    c.json(await listArrivalCandidates(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('query').dueOn)),
  )
  .post('/:id/arrival', jsonBody(arriveExpectedIncomeInput), async (c) =>
    c.json(await arriveExpectedIncome(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .post('/:id/skip', jsonBody(skipExpectedIncomeInput), async (c) =>
    c.json(await skipExpectedIncome(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .post('/:id/reopen', jsonBody(reopenExpectedIncomeInput), async (c) =>
    c.json(await reopenExpectedIncome(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .delete('/:id', async (c) => c.json(await deleteExpectedIncome(c.var.db, c.var.userId, c.req.param('id'))));
