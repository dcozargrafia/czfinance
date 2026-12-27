import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { httpPushEffects } from '../push/send-push';
import { createTransfer, createTransferInput } from './create-transfer';
import { convertToTransfer, convertToTransferInput } from './convert-to-transfer';
import { deleteTransfer } from './delete-transfer';
import { listTransfers, listTransfersInput, listTransfersPage } from './list-transfers';
import { markTransferReceived, markTransferReceivedInput } from './mark-transfer-received';
import { undoTransferConversion } from './undo-transfer-conversion';
import { updateTransfer, updateTransferInput } from './update-transfer';

export const transfersRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/', queryParams(listTransfersInput), async (c) =>
    c.json(await listTransfers(c.var.db, c.var.userId, c.req.valid('query'))),
  )
  .get('/page', queryParams(listTransfersInput), async (c) =>
    c.json(await listTransfersPage(c.var.db, c.var.userId, c.req.valid('query'))),
  )
  .post('/', jsonBody(createTransferInput), async (c) =>
    c.json(await createTransfer(c.var.db, c.var.userId, c.req.valid('json'), httpPushEffects(c)), 201),
  )
  .post('/convert', jsonBody(convertToTransferInput), async (c) =>
    c.json(await convertToTransfer(c.var.db, c.var.userId, c.req.valid('json')), 201),
  )
  .post('/:id/received', jsonBody(markTransferReceivedInput.omit({ id: true })), async (c) =>
    c.json(
      await markTransferReceived(
        c.var.db,
        c.var.userId,
        { ...c.req.valid('json'), id: c.req.param('id') },
        httpPushEffects(c),
      ),
    ),
  )
  .delete('/:id', async (c) => c.json(await deleteTransfer(c.var.db, c.var.userId, c.req.param('id'))))
  .post('/:id/undo-conversion', async (c) =>
    c.json(await undoTransferConversion(c.var.db, c.var.userId, c.req.param('id'))),
  )
  .patch('/:id', jsonBody(updateTransferInput), async (c) =>
    c.json(await updateTransfer(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'))),
  );
