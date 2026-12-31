import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { httpPushEffects } from '../push/send-push';
import { createTransaction, recordTransactionInput } from './create-transaction';
import { deleteTransaction } from './delete-transaction';
import { firstTransactionDay } from './first-transaction-day';
import { importTransactions, importTransactionsInput } from './import-transactions';
import {
  listTransactions,
  listTransactionsInput,
  listTransactionsPage,
  listTransactionsPageInput,
} from './list-transactions';
import { setTransactionsCategory, setTransactionsCategoryInput } from './set-transactions-category';
import { setTransactionsExcluded, setTransactionsExcludedInput } from './set-transactions-excluded';
import { summarizeTransactions, summarizeTransactionsInput } from './summarize-transactions';
import { updateTransaction, updateTransactionInput } from './update-transaction';

export const transactionsRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', queryParams(listTransactionsInput), async (c) =>
    c.json(await listTransactions(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  )
  .get('/page', queryParams(listTransactionsPageInput), async (c) =>
    c.json(await listTransactionsPage(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  )
  .get('/first-day', async (c) => c.json(await firstTransactionDay(c.var.db, c.var.userId)))
  .get('/summary', queryParams(summarizeTransactionsInput), async (c) =>
    c.json(await summarizeTransactions(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  )
  .post('/', jsonBody(recordTransactionInput), async (c) =>
    c.json(await createTransaction(c.var.db, c.var.userId, c.req.valid('json'), {}, httpPushEffects(c)), 201),
  )
  .post('/import', jsonBody(importTransactionsInput), async (c) =>
    c.json(await importTransactions(c.var.db, c.var.userId, c.var.locale, c.req.valid('json'), httpPushEffects(c))),
  )
  .post('/exclusion', jsonBody(setTransactionsExcludedInput), async (c) =>
    c.json(await setTransactionsExcluded(c.var.db, c.var.userId, c.req.valid('json'))),
  )
  .post('/category', jsonBody(setTransactionsCategoryInput), async (c) =>
    c.json(await setTransactionsCategory(c.var.db, c.var.userId, c.req.valid('json'), httpPushEffects(c))),
  )
  .patch('/:id', jsonBody(updateTransactionInput), async (c) =>
    c.json(await updateTransaction(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'), httpPushEffects(c))),
  )
  .delete('/:id', async (c) => c.json(await deleteTransaction(c.var.db, c.var.userId, c.req.param('id'))));
