import { Hono } from 'hono'
import type { AppEnv } from '../../app-env'
import { jsonBody } from '../../shared/http'
import { requireSession } from '../auth/require-session'
import { httpPushEffects } from '../push/send-push'
import {
  confirmRecurringTransfer,
  confirmRecurringTransferInput,
  skipRecurringTransfer,
} from './confirm-recurring-transfer'
import { createRecurringTransfer, createRecurringTransferInput } from './create-recurring-transfer'
import { deleteRecurringTransfer } from './delete-recurring-transfer'
import { listRecurringTransfers } from './list-recurring-transfers'

export const recurringTransfersRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', async (c) => c.json(await listRecurringTransfers(c.var.db, c.var.userId)))
  .post('/', jsonBody(createRecurringTransferInput), async (c) =>
    c.json(await createRecurringTransfer(c.var.db, c.var.userId, c.req.valid('json')), 201),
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
  .delete('/:id', async (c) => c.json(await deleteRecurringTransfer(c.var.db, c.var.userId, c.req.param('id'))))
