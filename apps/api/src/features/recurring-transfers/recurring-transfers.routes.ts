import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { httpPushEffects } from '../push/send-push';
import {
  confirmRecurringTransfer,
  confirmRecurringTransferInput,
  skipRecurringTransfer,
  undoSkipRecurringTransfer,
  undoSkipRecurringTransferInput,
} from './confirm-recurring-transfer';
import { convertRecurringExpense, convertRecurringExpenseInput } from './convert-recurring-expense';
import { createRecurringTransfer, createRecurringTransferInput } from './create-recurring-transfer';
import { deleteRecurringTransfer } from './delete-recurring-transfer';
import { listRecurringTransfers } from './list-recurring-transfers';
import { updateRecurringTransfer, updateRecurringTransferInput } from './update-recurring-transfer';

export const recurringTransfersRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', async (c) => c.json(await listRecurringTransfers(c.var.db, c.var.userId)))
  .post('/', jsonBody(createRecurringTransferInput), async (c) =>
    c.json(await createRecurringTransfer(c.var.db, c.var.userId, c.req.valid('json')), 201),
  )
  // The row is a recurring expense today and a recurring transfer after the write, so the route names
  // what it reads instead of pretending the id is a transfer.
  .post('/from-expense/:id', jsonBody(convertRecurringExpenseInput.omit({ id: true })), async (c) => {
    const result = await convertRecurringExpense(c.var.db, c.var.userId, {
      ...c.req.valid('json'),
      id: c.req.param('id'),
    });
    // A preview answers what the conversion would write, so it creates nothing.
    return c.json(result, 'preview' in result ? 200 : 201);
  })
  .patch('/:id', jsonBody(updateRecurringTransferInput), async (c) =>
    c.json(await updateRecurringTransfer(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  )
  .post('/:id/confirm', jsonBody(confirmRecurringTransferInput.omit({ id: true })), async (c) =>
    c.json(
      await confirmRecurringTransfer(
        c.var.db,
        c.var.userId,
        { ...c.req.valid('json'), id: c.req.param('id') },
        httpPushEffects(c),
      ),
    ),
  )
  .post('/:id/skip', async (c) =>
    c.json(await skipRecurringTransfer(c.var.db, c.var.userId, { id: c.req.param('id') })),
  )
  .post('/:id/undo-skip', jsonBody(undoSkipRecurringTransferInput.omit({ id: true })), async (c) =>
    c.json(await undoSkipRecurringTransfer(c.var.db, c.var.userId, { ...c.req.valid('json'), id: c.req.param('id') })),
  )
  .delete('/:id', async (c) => c.json(await deleteRecurringTransfer(c.var.db, c.var.userId, c.req.param('id'))));
