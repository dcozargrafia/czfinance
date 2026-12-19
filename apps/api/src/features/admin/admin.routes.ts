import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { jsonBody } from '../../shared/http';
import { requireSuperAdmin } from '../auth/require-super-admin';
import { getInstanceSettings, updateInstanceSettings, updateInstanceSettingsInput } from './admin-settings';
import { createInvite, createInviteInput, listInvites, revokeInvite } from './invites';

export const adminRoutes = new Hono<AppEnv>()
  .use(requireSuperAdmin)
  .get('/settings', async (c) => c.json(await getInstanceSettings(c.var.db, c.env)))
  .patch('/settings', jsonBody(updateInstanceSettingsInput), async (c) =>
    c.json(await updateInstanceSettings(c.var.db, c.env, c.req.valid('json'))),
  )
  .get('/invites', async (c) => c.json(await listInvites(c.var.db)))
  .post('/invites', jsonBody(createInviteInput), async (c) =>
    c.json(
      await createInvite(c.var.db, c.var.userId, new URL(c.req.url).origin, c.req.valid('json'), {
        env: c.env,
        locale: c.var.locale,
      }),
      201,
    ),
  )
  .delete('/invites/:id', async (c) => c.json(await revokeInvite(c.var.db, c.req.param('id'))));
