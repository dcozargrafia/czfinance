import { Hono } from 'hono'
import type { AppEnv } from '../../app-env'
import { jsonBody } from '../../shared/http'
import { requireSession } from '../auth/require-session'
import { deleteCredentials } from './delete-credentials'
import { getCredentials } from './get-credentials'
import { bankSyncSecret, saveCredentials, saveCredentialsInput } from './save-credentials'

// The user's own Enable Banking credentials. The key goes in and never comes back out.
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
