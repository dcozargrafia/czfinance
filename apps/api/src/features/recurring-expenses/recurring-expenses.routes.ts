import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { httpPushEffects } from '../push/send-push';
import {
  confirmRecurringExpense,
  confirmRecurringExpenseInput,
  deleteRecurringExpense,
  skipRecurringExpense,
  undoSkipRecurringExpense,
  undoSkipRecurringExpenseInput,
} from './confirm-recurring-expense';
import { createRecurringExpense, createRecurringExpenseInput } from './create-recurring-expense';
import { dismissSubscriptionSuggestion, dismissSubscriptionSuggestionInput } from './dismiss-subscription-suggestion';
import { listSubscriptionSuggestions } from './list-subscription-suggestions';
import { listRecurringExpenses, listRecurringExpensesInput } from './list-recurring-expenses';
import { updateRecurringExpense, updateRecurringExpenseInput } from './update-recurring-expense';

export const recurringExpensesRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', queryParams(listRecurringExpensesInput), async (c) =>
    c.json(await listRecurringExpenses(c.var.db, c.var.userId, c.var.locale, c.req.valid('query'))),
  )
  .get('/suggestions', async (c) => c.json(await listSubscriptionSuggestions(c.var.db, c.var.userId)))
  .post('/suggestions/dismiss', jsonBody(dismissSubscriptionSuggestionInput), async (c) =>
    c.json(await dismissSubscriptionSuggestion(c.var.db, c.var.userId, c.req.valid('json'))),
  )
  .post('/', jsonBody(createRecurringExpenseInput), async (c) =>
    c.json(await createRecurringExpense(c.var.db, c.var.userId, c.req.valid('json')), 201),
  )
  .patch('/:id', jsonBody(updateRecurringExpenseInput), async (c) =>
    c.json(await updateRecurringExpense(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .post('/:id/confirm', jsonBody(confirmRecurringExpenseInput.omit({ id: true })), async (c) =>
    c.json(
      await confirmRecurringExpense(
        c.var.db,
        c.var.userId,
        { ...c.req.valid('json'), id: c.req.param('id') },
        httpPushEffects(c),
      ),
    ),
  )
  .post('/:id/skip', async (c) => c.json(await skipRecurringExpense(c.var.db, c.var.userId, { id: c.req.param('id') })))
  .post('/:id/undo-skip', jsonBody(undoSkipRecurringExpenseInput.omit({ id: true })), async (c) =>
    c.json(await undoSkipRecurringExpense(c.var.db, c.var.userId, { ...c.req.valid('json'), id: c.req.param('id') })),
  )
  .delete('/:id', async (c) => c.json(await deleteRecurringExpense(c.var.db, c.var.userId, c.req.param('id'))));
