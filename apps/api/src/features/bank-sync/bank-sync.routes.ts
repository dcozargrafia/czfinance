import { Hono } from 'hono'
import type { AppEnv } from '../../app-env'
import { jsonBody, queryParams } from '../../shared/http'
import { requireSession } from '../auth/require-session'
import { bankCallbackQuery, completeConnection } from './bank-callback'
import { deleteConnection } from './delete-connection'
import { deleteCredentials } from './delete-credentials'
import { getCredentials } from './get-credentials'
import { aspspsQuery, listAspsps } from './list-aspsps'
import { listConnections } from './list-connections'
import { bankSyncSecret, saveCredentials, saveCredentialsInput } from './save-credentials'
import { startConnection, startConnectionInput } from './start-connection'
import { updateLink, updateLinkInput } from './update-link'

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
    c.json(await deleteCredentials(c.var.db, c.var.userId, bankSyncSecret(c.env.BANK_CREDENTIALS_KEY) !== null)),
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
    const result = await completeConnection(c.var.db, c.var.userId, c.req.valid('query'), c.env.BANK_CREDENTIALS_KEY)
    return c.redirect(`${new URL(c.req.url).origin}/accounts?bankSync=${result}`, 302)
  })
  .get('/connections', async (c) => c.json(await listConnections(c.var.db, c.var.userId)))
  .patch('/links/:id', jsonBody(updateLinkInput), async (c) =>
    c.json(
      await updateLink(c.var.db, c.var.userId, c.req.param('id'), c.req.valid('json'), c.env.BANK_CREDENTIALS_KEY),
    ),
  )
  .delete('/connections/:id', async (c) =>
    c.json(await deleteConnection(c.var.db, c.var.userId, c.req.param('id'), c.env.BANK_CREDENTIALS_KEY)),
  )
