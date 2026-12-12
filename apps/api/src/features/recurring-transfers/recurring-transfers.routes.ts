import { Hono } from 'hono'
import type { AppEnv } from '../../app-env'
import { jsonBody } from '../../shared/http'
import { requireSession } from '../auth/require-session'
import { createRecurringTransfer, createRecurringTransferInput } from './create-recurring-transfer'
import { deleteRecurringTransfer } from './delete-recurring-transfer'
import { listRecurringTransfers } from './list-recurring-transfers'

export const recurringTransfersRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', async (c) => c.json(await listRecurringTransfers(c.var.db, c.var.userId)))
  .post('/', jsonBody(createRecurringTransferInput), async (c) =>
    c.json(await createRecurringTransfer(c.var.db, c.var.userId, c.req.valid('json')), 201),
  )
  .delete('/:id', async (c) => c.json(await deleteRecurringTransfer(c.var.db, c.var.userId, c.req.param('id'))))
