import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody, queryParams } from '../../shared/http';
import { requireSession } from '../auth/require-session';
import { getWaitUntil, httpPushEffects } from '../push/send-push';
import { acceptIntoTransfer, acceptIntoTransferInput } from './accept-into-transfer';
import { acceptPair, acceptPairInput } from './accept-pair';
import { acceptRows, acceptRowsInput } from './accept-rows';
import { acceptTransfer, acceptTransferInput } from './accept-transfer';
import { bankCallbackQuery, completeConnection } from './bank-callback';
import { deleteConnection } from './delete-connection';
import { deleteCredentials } from './delete-credentials';
import { dismissRows, dismissRowsInput } from './dismiss-rows';
import { countInbox, getInbox, getInboxPairs } from './get-inbox';
import { getCredentials } from './get-credentials';
import { aspspsQuery, listAspsps } from './list-aspsps';
import { listConnections } from './list-connections';
import { bankSyncSecret, saveCredentials, saveCredentialsInput } from './save-credentials';
import { psuHeadersFromRequest } from './psu-headers';
import { startConnection, startConnectionInput } from './start-connection';
import { syncLinkNow } from './sync-link-now';
import { undoInboxTransfer } from './undo-inbox-transfer';
import { updateLink, updateLinkInput } from './update-link';

// The user's own Enable Banking application: its credentials, its bank consents, and the accounts
// each consent shares. The key and the session id go in and never come back out.
export const bankSyncRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/credentials', async (c) =>
    c.json(await getCredentials(c.var.db, c.var.userId, bankSyncSecret(c.env.BANK_CREDENTIALS_KEY) !== null)),
  )
  .put('/credentials', jsonBody(saveCredentialsInput), async (c) =>
    c.json(await saveCredentials(c.var.db, c.var.userId, c.req.valid('json'), c.env.BANK_CREDENTIALS_KEY)),
  )
  .delete('/credentials', async (c) =>
    c.json(await deleteCredentials(c.var.db, c.var.userId, c.env.BANK_CREDENTIALS_KEY)),
  )
  .get('/aspsps', queryParams(aspspsQuery), async (c) =>
    c.json(await listAspsps(c.var.db, c.var.userId, c.req.valid('query').country, c.env.BANK_CREDENTIALS_KEY)),
  )
  .post('/connections', jsonBody(startConnectionInput), async (c) =>
    c.json(
      await startConnection(c.var.db, c.var.userId, c.req.valid('json'), {
        secret: c.env.BANK_CREDENTIALS_KEY,
        origin: new URL(c.req.url).origin,
      }),
    ),
  )
  // The bank redirects the browser here, so the session cookie arrives with the top-level request.
  .get('/callback', queryParams(bankCallbackQuery), async (c) => {
    const result = await completeConnection(c.var.db, c.var.userId, c.req.valid('query'), c.env.BANK_CREDENTIALS_KEY);
    return c.redirect(`${new URL(c.req.url).origin}/accounts?bankSync=${result}`, 302);
  })
  .get('/connections', async (c) => c.json(await listConnections(c.var.db, c.var.userId)))
  .patch('/links/:id', jsonBody(updateLinkInput), async (c) =>
    c.json(
      await updateLink(
        c.var.db,
        c.var.userId,
        c.req.param('id'),
        c.req.valid('json'),
        c.env.BANK_CREDENTIALS_KEY,
        getWaitUntil(c),
        // The mapping's first fetch runs with the user here, so it tells the bank who is asking.
        psuHeadersFromRequest(c.req.raw.headers),
      ),
    ),
  )
  // The button that syncs one account now (S1). The daily sync keeps running; this complements it,
  // and being told the user is there spends the attended quota instead.
  .post('/links/:id/sync', async (c) =>
    c.json(
      await syncLinkNow(
        c.var.db,
        c.var.userId,
        c.req.param('id'),
        c.env.BANK_CREDENTIALS_KEY,
        psuHeadersFromRequest(c.req.raw.headers),
        getWaitUntil(c),
      ),
    ),
  )
  .delete('/connections/:id', async (c) =>
    c.json(await deleteConnection(c.var.db, c.var.userId, c.req.param('id'), c.env.BANK_CREDENTIALS_KEY)),
  )
  // The review inbox (S5, S12): nothing is booked until the user says so.
  .get('/inbox', async (c) => c.json(await getInbox(c.var.db, c.var.userId, c.var.locale)))
  .get('/inbox/count', async (c) => c.json(await countInbox(c.var.db, c.var.userId)))
  .get('/inbox/pairs', async (c) => c.json({ pairs: await getInboxPairs(c.var.db, c.var.userId, c.var.locale) }))
  .post('/inbox/accept', jsonBody(acceptRowsInput), async (c) =>
    c.json(await acceptRows(c.var.db, c.var.userId, c.var.locale, c.req.valid('json'), httpPushEffects(c))),
  )
  .post('/inbox/dismiss', jsonBody(dismissRowsInput), async (c) =>
    c.json(await dismissRows(c.var.db, c.var.userId, c.req.valid('json'))),
  )
  // The two halves of a transfer between the user's own accounts become one transfer, never two movements.
  .post('/inbox/accept-pair', jsonBody(acceptPairInput), async (c) =>
    c.json(await acceptPair(c.var.db, c.var.userId, c.var.locale, c.req.valid('json'))),
  )
  // One waiting row whose other leg is not in the inbox yet: the user names the other side.
  .post('/inbox/accept-transfer', jsonBody(acceptTransferInput), async (c) =>
    c.json(await acceptTransfer(c.var.db, c.var.userId, c.var.locale, c.req.valid('json'))),
  )
  // The leg a later sync brought joins the transfer that already holds its other one, with no new booking.
  .post('/inbox/accept-into-transfer', jsonBody(acceptIntoTransferInput), async (c) =>
    c.json(await acceptIntoTransfer(c.var.db, c.var.userId, c.req.valid('json'))),
  )
  // Undo of a transfer booked from the inbox: its rows wait again instead of disappearing with it.
  .post('/inbox/transfer/:id/undo', async (c) =>
    c.json(await undoInboxTransfer(c.var.db, c.var.userId, c.req.param('id'))),
  );
